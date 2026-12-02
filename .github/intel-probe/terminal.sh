#!/usr/bin/env bash
# Expose a single login command over pinned SSH. The public relay carries SSH ciphertext.
set -eu
umask 077
state="$RUNNER_TEMP/intel-terminal"
mkdir -m 700 "$state"
ssh-keygen -q -t ed25519 -N '' -C intel-runner -f "$state/host"
runner=$(id -un)
node_bin=$(dirname "$(command -v node)")
cli="$RUNNER_TEMP/worker/node_modules/.bin/codex"
cat > "$state/login" <<EOF
#!/bin/sh
exec /usr/bin/env -i HOME="$LOGIN_HOME" CODEX_HOME="$LOGIN_HOME/.codex" PATH="$node_bin:/usr/bin:/bin" TERM=xterm-256color "$cli" login --device-auth
EOF
chmod 700 "$state/login"
cp .github/intel-probe/operator.pub "$state/authorized_keys"
cat > "$state/sshd_config" <<EOF
Port 29433
ListenAddress 127.0.0.1
HostKey $state/host
PidFile $state/sshd.pid
AllowUsers $runner
AuthorizedKeysFile $state/authorized_keys
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
UsePAM no
DisableForwarding yes
PermitTunnel no
PermitUserRC no
PermitUserEnvironment no
ForceCommand $state/login
EOF
sudo /usr/sbin/sshd -t -f "$state/sshd_config"
sudo /usr/sbin/sshd -f "$state/sshd_config" -E "$state/sshd.log"
# Run the relay as a separate OS user without access to the runner home or SSH keys.
relay=$(command -v cloudflared)
sudo -u nobody /usr/bin/env -i HOME=/var/empty PATH=/usr/bin:/bin "$relay" tunnel --no-autoupdate --protocol http2 --url ssh://127.0.0.1:29433 >"$state/relay.log" 2>&1 &
for count in {1..60}; do
  hostname=$(sed -nE 's@.*https://([a-z0-9-]+\.trycloudflare\.com).*@\1@p' "$state/relay.log" | head -1)
  if test -n "$hostname"; then break; fi
  sleep 1
done
test -n "$hostname" || { echo "The relay did not allocate a hostname."; exit 1; }
# Verify the listener can be signaled before asking the operator to log in.
listener_pid=$(sudo cat "$state/sshd.pid")
[[ "$listener_pid" =~ ^[1-9][0-9]*$ ]]
sudo kill -0 "$listener_pid"
printf 'INTEL_LISTENER_PID=%s\n' "$listener_pid" >> "$GITHUB_ENV"
# Only public endpoint metadata goes into the artifact.
mkdir "$state/public"
printf '%s\n' "$hostname" > "$state/public/hostname"
printf '%s\n' "$runner" > "$state/public/username"
awk '{print "intel-qualification " $1 " " $2}' "$state/host.pub" > "$state/public/known_hosts"
