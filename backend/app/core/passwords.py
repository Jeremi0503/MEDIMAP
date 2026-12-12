import base64
import hashlib
import os


def hash_password(value: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(value.encode(), salt=salt, n=2**17, r=8, p=1, maxmem=256 * 1024**2)
    return "scrypt$131072$8$1$" + "$".join(
        base64.b64encode(part).decode() for part in (salt, digest)
    )
