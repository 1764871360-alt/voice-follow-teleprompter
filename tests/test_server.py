import http.client
import json
import pathlib
import tempfile
import threading
import unittest
from unittest import mock

import server


class ServerUnitTests(unittest.TestCase):
    def test_filename_and_mime_rules(self):
        self.assertEqual(server.sanitize_recording_name('  演讲:第一版?.mp4  '), '演讲_第一版_.mp4')
        self.assertEqual(server.media_extension('video/mp4;codecs=avc1'), '.mp4')
        self.assertEqual(server.media_extension('video/webm;codecs=vp9'), '.webm')
        self.assertIsNone(server.media_extension('application/octet-stream'))

    def test_local_address_rules(self):
        self.assertTrue(server.client_is_local_address('127.0.0.1'))
        self.assertTrue(server.client_is_local_address('::1'))
        self.assertFalse(server.client_is_local_address('192.168.1.20'))


class ServerIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_root = pathlib.Path(tempfile.mkdtemp(prefix='voice-follow-tests-'))
        cls.web_root = cls.temp_root / 'web'
        cls.recordings = cls.temp_root / 'recordings'
        cls.web_root.mkdir()
        (cls.web_root / 'index.html').write_text('<!doctype html><title>test</title>', encoding='utf-8')
        cls.ffmpeg_patch = mock.patch('server.find_ffmpeg', return_value=None)
        cls.ffmpeg_patch.start()
        cls.httpd = server.create_server(port=0, web_root=cls.web_root, recordings_dir=cls.recordings)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=3)
        cls.ffmpeg_patch.stop()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        payload = response.read()
        connection.close()
        return response.status, response.headers, payload

    def test_status_is_read_only_and_reports_capabilities(self):
        status, _, payload = self.request('GET', '/api/status')
        result = json.loads(payload)
        self.assertEqual(status, 200)
        self.assertTrue(result['ok'])
        self.assertEqual(result['version'], '1.0.0')
        self.assertTrue(result['recordings_writable'])
        self.assertFalse(result['ffmpeg_available'])

    def test_mp4_and_webm_are_saved_by_real_mime(self):
        for mime, expected in [('video/mp4', '.mp4'), ('video/webm;codecs=vp9', '.webm')]:
            status, _, payload = self.request(
                'POST', '/api/save-recording?name=%E6%B5%8B%E8%AF%95.exe', b'valid-video-bytes',
                {'Content-Type': mime, 'Content-Length': '17', 'Origin': f'http://127.0.0.1:{self.port}'},
            )
            result = json.loads(payload)
            self.assertEqual(status, 200)
            self.assertTrue(result['filename'].endswith(expected))
            self.assertTrue((self.recordings / result['filename']).exists())

    def test_rejects_invalid_empty_and_oversized_requests(self):
        cases = [
            ({'Content-Type': 'text/plain', 'Content-Length': '3'}, b'bad', 415),
            ({'Content-Type': 'video/mp4', 'Content-Length': '0'}, b'', 400),
            ({'Content-Type': 'video/mp4', 'Content-Length': str(server.MAX_RECORDING_BYTES + 1)}, b'', 413),
        ]
        for headers, body, expected in cases:
            status, _, _ = self.request('POST', '/api/save-recording', body, headers)
            self.assertEqual(status, expected)

    def test_rejects_non_local_origin(self):
        status, _, _ = self.request(
            'POST', '/api/save-recording', b'video',
            {'Content-Type': 'video/mp4', 'Content-Length': '5', 'Origin': 'https://example.com'},
        )
        self.assertEqual(status, 403)


if __name__ == '__main__':
    unittest.main()
