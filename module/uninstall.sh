#!/system/bin/sh
# dsh-root-shell —— 卸载模块时清掉监听与临时文件。
pkill -f 'dsh-root-shell-conn.sh' 2>/dev/null
pkill -f 'root-shell/bridge.sh' 2>/dev/null
rm -f /data/local/tmp/dsh-root-shell-conn.sh /data/local/tmp/dsh-root-shell.log 2>/dev/null
exit 0
