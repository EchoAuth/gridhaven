import socket
import ssl
from typing import Any

from cryptography import x509
from cryptography.x509.oid import NameOID


def _name(name: x509.Name) -> str:
    cns = name.get_attributes_for_oid(NameOID.COMMON_NAME)
    return str(cns[0].value) if cns else name.rfc4514_string()


def fetch_cert_info(host: str, port: int = 443, timeout: float = 5.0) -> dict[str, Any] | None:
    """Read the peer certificate without validating it. Returns None on any failure."""
    try:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with socket.create_connection((host, port), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as tls:
                der = tls.getpeercert(binary_form=True)
        if not der:
            return None
        cert = x509.load_der_x509_certificate(der)
        return {
            "expires_at": cert.not_valid_after_utc.isoformat(),
            "issuer": _name(cert.issuer),
            "subject": _name(cert.subject),
        }
    except Exception:
        return None
