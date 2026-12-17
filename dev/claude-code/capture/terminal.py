"""Relay the PTY and wait for Claude to exit before its temporary home is removed."""

import errno
import os
import pty
import select
import signal
import sys

pid, master = pty.fork()
if pid == 0:
    os.execvp(sys.argv[1], sys.argv[1:])

signal.signal(signal.SIGTERM, lambda *_: sys.exit())
try:
    while True:
        for source in select.select([0, master], [], [])[0]:
            data = os.read(source, 4096)
            if not data:
                sys.exit()
            target = master if source == 0 else 1
            while data:
                written = os.write(target, data)
                data = data[written:]
except OSError as error:
    # Linux reports a closed PTY as EIO.
    if error.errno != errno.EIO:
        raise
finally:
    os.close(master)
    os.waitpid(pid, 0)
