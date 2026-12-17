"""Start point of the bundled engine (PyInstaller). Same program as the `rib` command."""

import sys

from rib import main

if __name__ == "__main__":
    sys.exit(main())
