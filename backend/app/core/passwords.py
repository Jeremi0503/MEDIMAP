import base64
import hashlib
import hmac
import os
from threading import BoundedSemaphore

password_slots = BoundedSemaphore(2)


def matches_password(value: str, raw: str) -> bool:
    parts = raw.split("$")
    valid = len(parts) == 6 and parts[:4] == ["scrypt", "131072", "8", "1"]
    salt = base64.b64decode(parts[4]) if valid else bytes(16)
    digest = hashlib.scrypt(value.encode(), salt=salt, n=2**17, r=8, p=1, maxmem=256 * 1024**2)
    return valid and hmac.compare_digest(digest, base64.b64decode(parts[5]))


def hash_password(value: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(value.encode(), salt=salt, n=2**17, r=8, p=1, maxmem=256 * 1024**2)
    return "scrypt$131072$8$1$" + "$".join(
        base64.b64encode(part).decode() for part in (salt, digest)
    )
