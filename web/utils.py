"""Shared utility helpers for PC Remote Lock.

Currently contains the atomic JSON writer used for ``config.json`` so that
the application never leaves a partially-written configuration file behind.
The helper is intentionally generic so a future in-app Config UI can reuse it
without duplicating the safety logic.
"""

import json
import logging
import os
import tempfile
from typing import Any, Dict

logger = logging.getLogger("PCRemoteLock.Utils")


def write_json_atomic(path, data):
    # type: (str, Dict[str, Any]) -> bool
    """Atomically write ``data`` as JSON to ``path``.

    Strategy:
        1. Serialize to a temporary file in the same directory as ``path``
           (same filesystem is required for an atomic ``os.replace``).
        2. ``flush()`` + ``os.fsync()`` so the bytes are on disk.
        3. ``os.replace(tmp, path)`` — atomic on both Windows and POSIX.

    The original file is never left half-written: either the replace succeeds
    wholesale, or the old file remains untouched.

    Args:
        path: Destination file path.
        data: JSON-serializable mapping.

    Returns:
        ``True`` on success, ``False`` on failure (error is logged).
    """
    directory = os.path.dirname(os.path.abspath(path))
    tmp_fd = None
    tmp_path = None
    try:
        # Create a uniquely-named temp file in the target directory
        tmp_fd, tmp_path = tempfile.mkstemp(
            prefix=os.path.basename(path) + ".",
            suffix=".tmp",
            dir=directory,
        )
        with os.fdopen(tmp_fd, "w", encoding="utf-8") as f:
            tmp_fd = None  # ownership transferred to the file object
            json.dump(data, f, indent=4)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, path)
        tmp_path = None  # already consumed by os.replace
        return True
    except (OSError, TypeError, ValueError) as exc:
        logger.error("Atomic write to %s failed: %s", path, exc)
        return False
    finally:
        # Best-effort cleanup of the temp file if anything above failed
        if tmp_fd is not None:
            try:
                os.close(tmp_fd)
            except OSError:
                pass
        if tmp_path is not None:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
