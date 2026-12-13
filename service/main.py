"""Entry point of the kirimasim-vscode reader service.

The extension starts this file as ``python3 -I -B main.py --root <root>``. Isolated mode
keeps the workspace and the environment off ``sys.path``; this file adds only its own
directory. Keep the syntax here readable by old interpreters, so that an unsupported
Python reports its version instead of failing with a syntax error.
"""

import os
import sys

REQUIRED = (3, 12)

if sys.version_info < REQUIRED:
    sys.stderr.write(
        "kirimasim-reader: Python %d.%d or later is required; this is %s\n"
        % (REQUIRED[0], REQUIRED[1], sys.version.split()[0])
    )
    sys.exit(3)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from kirimasim_reader.server import main  # noqa: E402

sys.exit(main(sys.argv[1:]))
