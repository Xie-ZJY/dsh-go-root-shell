#!/system/bin/sh
# dsh-root-shell —— KernelSU / Magisk 模块启动入口（late_start）。
export PATH=/system/bin:/system/xbin:/product/bin:/vendor/bin
MODDIR=${0%/*}
LOG=/data/local/tmp/dsh-root-shell.log

# 清掉旧实例，避免升级或重启后叠了多个监听。
pkill -f 'dsh-root-shell-conn.sh' 2>/dev/null
pkill -f 'root-shell/bridge.sh' 2>/dev/null
sleep 1

setsid /system/bin/sh "$MODDIR/bridge.sh" </dev/null >/dev/null 2>&1 &
echo "service start pid $!" >>"$LOG"
exit 0
