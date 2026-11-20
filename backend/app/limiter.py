"""Rate limiting instance using slowapi with CIDR-aware right-to-left proxy chain resolution."""

import ipaddress
from fastapi import Request
from slowapi import Limiter
from app.config import settings


def get_client_ip(request: Request) -> str:
    """Safely resolve client IP address using right-to-left proxy chain traversal.

    Requirements:
    1. Inspect the original TCP peer address (request.client.host).
    2. Only process forwarding headers if the immediate TCP peer belongs to a configured trusted proxy/CIDR.
    3. Parse the X-Forwarded-For chain from right to left.
    4. Skip intermediate trusted proxy hops and select the first untrusted address as the client IP.
    5. Validate IP syntax for each hop; safely skip malformed entries.
    6. If no valid untrusted IP is found or all hops are trusted, fall back safely to the peer IP.
    """
    peer_ip = request.client.host if request.client else "127.0.0.1"

    # Direct connection: if immediate TCP peer is not in TRUSTED_PROXIES, never trust X-Forwarded-For
    if not settings.is_ip_trusted(peer_ip):
        return peer_ip

    forwarded_header = request.headers.get("X-Forwarded-For")
    if not forwarded_header:
        return peer_ip

    raw_hops = [h.strip() for h in forwarded_header.split(",") if h.strip()]
    if not raw_hops:
        return peer_ip

    # Traverse from right (closest proxy to us) to left (original client)
    for hop in reversed(raw_hops):
        try:
            ip_obj = ipaddress.ip_address(hop)
            hop_str = str(ip_obj)
        except ValueError:
            # Skip malformed/invalid IP entries
            continue

        # If this hop is not a trusted proxy, it is the authentic client IP
        if not settings.is_ip_trusted(hop_str):
            return hop_str

    # If all hops in the chain were trusted proxies, fall back to peer_ip
    return peer_ip


limiter = Limiter(
    key_func=get_client_ip,
    storage_uri=settings.RATE_LIMIT_STORAGE_URL if settings.RATE_LIMIT_STORAGE_URL else "memory://",
    default_limits=[],
)
