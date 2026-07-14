# Contributing

感谢你愿意改进随声提词器。

## 开发环境

- Python 3.10 或更高版本
- Node.js 20 或更高版本（仅运行前端单元测试）
- Edge 或 Chrome（手工测试摄像头和麦克风）

## 本地运行

```powershell
py -3 server.py
```

然后打开终端显示的本地地址。也可以直接双击 `启动随声提词器.cmd`。

## 提交前检查

```powershell
python -m unittest discover -s tests -p "test_*.py"
node --test tests/core.test.mjs
python tests/privacy_scan.py .
```

请不要提交真实录像、私人逐字稿、凭证、个人目录或运行时文件。新功能应当保持
本地优先，不引入分析脚本、广告或云端上传。
