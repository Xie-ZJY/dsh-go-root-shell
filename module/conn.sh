#!/system/bin/sh
# dsh-root-shell —— 处理一条连接：校验 token 后以 root 执行一条命令。
#
# 协议：第一行是 token，之后全部内容是一条 Android sh 命令。
# 输出后跟 __RC__<退出码>；token 不对时输出 AUTH_FAIL 并断开。
export PATH=/system/bin:/system/xbin:/product/bin:/vendor/bin

find_token() {
  if [ -n "$DSH_TOKEN_FILE" ]; then echo "$DSH_TOKEN_FILE"; return; fi
  for base in /data/user/0 /data/data; do
    for sub in files/runtime/rootfs files/ubuntu/rootfs files/proot/rootfs files/rootfs; do
      f="$base"/*/"$sub/root/.dsh/root-shell/token"
      for hit in $f; do
        [ -s "$hit" ] && { echo "$hit"; return; }
      done
    done
  done
  ls /data/user/0/*/files/runtime/rootfs/root/.dsh/root-shell/token 2>/dev/null | head -n 1
}

TOKEN_FILE=$(find_token)
IFS= read -r token || exit 1
expected=$(cat "$TOKEN_FILE" 2>/dev/null)
if [ -z "$expected" ] || [ "$token" != "$expected" ]; then
  echo "AUTH_FAIL"
  exit 1
fi

cmd=$(cat)
if [ -z "$cmd" ]; then
  echo "__RC__0"
  exit 0
fi

/system/bin/sh -c "$cmd" 2>&1
rc=$?
echo "__RC__$rc"
