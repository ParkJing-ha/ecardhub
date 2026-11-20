"""Server-side role boundaries; ownership/assignments are enforced separately."""
from rest_framework.permissions import BasePermission, SAFE_METHODS
from .models import User


def is_system_admin(user):
    return bool(user.is_authenticated and (user.is_superuser or user.role == User.Role.SUPER_ADMIN))


def is_usher(user):
    return bool(user.is_authenticated and not is_system_admin(user) and user.role == User.Role.USHER)


class EventRolePermission(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user.is_authenticated or not user.is_active:
            return False
        if is_system_admin(user) or user.role == User.Role.EVENT_HOST:
            return True
        if is_usher(user):
            return ((request.method in SAFE_METHODS and getattr(view, "allow_usher_read", False)) or
                    (request.method == "POST" and getattr(view, "allow_usher_checkin", False)))
        return False
