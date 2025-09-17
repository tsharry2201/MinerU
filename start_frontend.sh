#!/bin/bash

# 确保在 mineru 目录中运行
cd "$(dirname "$0")"

# 启动代理服务器（包含前端和API代理）
echo "启动前端代理服务器在端口 8080..."
python3 proxy_server.py &

echo "前端服务器已启动！"
echo "请在本地机器上使用以下命令进行 SSH 端口转发："
echo "ssh -L 8000:localhost:8000 -L 8080:localhost:8080 username@your-server-ip"
echo ""
echo "然后在本地浏览器中访问："
echo "http://localhost:8080/index.html"
echo ""
echo "按 Ctrl+C 停止服务器"
wait

