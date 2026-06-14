#!/bin/bash
# 安装 Chrome Memory Manager Native Messaging Host
# 将 host 注册到 Chrome，使其能通过 ps 获取精确的进程内存

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_NAME="com.chrome.memory.manager"
HOST_SCRIPT="$SCRIPT_DIR/chrome_memory_host.py"
MANIFEST_SRC="$SCRIPT_DIR/${HOST_NAME}.json"

# 确保 Python 脚本可执行
chmod +x "$HOST_SCRIPT"

# macOS Native Messaging 注册目录
NM_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
mkdir -p "$NM_DIR"

# 获取扩展 ID（需要先在 chrome://extensions 获取）
echo ""
echo "========================================="
echo "  Chrome 内存管家 - Native Host 安装"
echo "========================================="
echo ""
echo "请先在 chrome://extensions 页面找到「Chrome 内存管家」的扩展 ID"
echo "（开启开发者模式后可见，格式如：abcdefghijklmnopqrstuvwxyz）"
echo ""
read -p "请输入扩展 ID: " EXT_ID

if [ -z "$EXT_ID" ]; then
  echo "❌ 扩展 ID 不能为空"
  exit 1
fi

# 生成带正确扩展 ID 的 manifest
cat > "$NM_DIR/${HOST_NAME}.json" << EOF
{
  "name": "${HOST_NAME}",
  "description": "Chrome Memory Manager Native Host",
  "path": "${HOST_SCRIPT}",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://${EXT_ID}/"
  ]
}
EOF

echo ""
echo "✅ Native Host 已安装到:"
echo "   $NM_DIR/${HOST_NAME}.json"
echo ""
echo "📝 Host 脚本路径:"
echo "   $HOST_SCRIPT"
echo ""
echo "🔄 请在 Chrome 扩展页面刷新扩展，然后点击扩展图标即可使用。"
echo ""
