#!/system/bin/sh
# dsh-root-shell —— 常驻监听 127.0.0.1:47220。桥退出后自动拉起。
export PATH=/system/bin:/system/xbin:/product/bin:/vendor/bin
MODDIR=${0%/*}
PORT=${DSH_ROOT_SHELL_MODULE_PORT:-47220}
PAYLOAD=/data/local/tmp/dsh-root-shell-conn.sh
LOG=/data/local/tmp/dsh-root-shell.log

cp "$MODDIR/conn.sh" "$PAYLOAD" 2>>"$LOG"
chmod 700 "$PAYLOAD" 2>>"$LOG"

# 已经有人监听就不要再 bind，避免刷失败日志。
if netstat -ltn 2>/dev/null | grep -q "127.0.0.1:$PORT "; then
  echo "port $PORT already served" >>"$LOG"
  exit 0
fi

echo "bridge start port $PORT" >>"$LOG"
while :; do
  /system/bin/toybox nc -L -s 127.0.0.1 -p "$PORT" /system/bin/sh "$PAYLOAD" 2>>"$LOG"
  sleep 1
  if netstat -ltn 2>/dev/null | grep -q "127.0.0.1:$PORT "; then
    exit 0
  fi
  sleep 1
done
