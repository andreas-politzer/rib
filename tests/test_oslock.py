import os
import subprocess
import sys
import threading
import time

from rib.oslock import exclusive, process_alive


def test_the_lock_makes_a_second_holder_wait(tmp_path):
    order = []
    lock_path = tmp_path / "sub" / ".lock"
    started = threading.Event()

    def second():
        started.set()
        with exclusive(lock_path):
            order.append("second")

    with exclusive(lock_path):
        thread = threading.Thread(target=second)
        thread.start()
        started.wait()
        time.sleep(0.2)
        order.append("first")
    thread.join(timeout=5)
    assert order == ["first", "second"]


def test_process_alive_tells_running_from_finished():
    assert process_alive(os.getpid()) is True
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait()
    assert process_alive(child.pid) is False
