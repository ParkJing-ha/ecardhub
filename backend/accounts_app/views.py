from django.db import IntegrityError, transaction
from .models import User
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework_simplejwt.views import TokenObtainPairView

from .serializers import (
    RegisterSerializer,
    LoginSerializer,
    LogoutSerializer,
    ProfileSerializer,
)

from rest_framework.permissions import IsAuthenticated
from rest_framework.throttling import UserRateThrottle, AnonRateThrottle


class RegisterView(APIView):

    def post(self, request):

        serializer = RegisterSerializer(
            data=request.data
        )

        if serializer.is_valid():

            try:
                with transaction.atomic():
                    user = serializer.save()
            except IntegrityError:
                return Response({"detail": "Email or phone number is already registered."}, status=400)

            return Response(
                {
                    "message": "Account created successfully.",
                    "user": {
                        "id": user.id,
                        "full_name": user.full_name,
                        "email": user.email,
                        "phone_number": user.phone_number,
                        "role": user.role,
                    }
                },
                status=status.HTTP_201_CREATED
            )

        return Response(
            serializer.errors,
            status=status.HTTP_400_BAD_REQUEST
        )


class LoginThrottle(AnonRateThrottle):
    scope = "login"
    rate = "10/min"

    def get_cache_key(self, request, view):
        from django.utils.crypto import salted_hmac
        # The Next.js proxy shares one IP: separate accounts must not block each other.
        email = str(request.data.get("email", "")).strip().casefold()
        identity = salted_hmac("login-throttle", self.get_ident(request) + ":" + email).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": identity}


class LoginView(TokenObtainPairView):
    throttle_classes = [LoginThrottle]

    serializer_class = LoginSerializer

class ProfileUpdateThrottle(UserRateThrottle):
    scope = "profile_update"
    rate = "10/min"


class MeView(APIView):

    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [ProfileUpdateThrottle()] if self.request.method == "PATCH" else []

    def get(self, request):
        return Response(ProfileSerializer(request.user).data)

    def patch(self, request):
        try:
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=request.user.pk)
                serializer = ProfileSerializer(user, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)
                serializer.save()
                return Response(serializer.data)
        except IntegrityError:
            return Response({"detail": "Email or phone number is already registered."}, status=400)


class LogoutView(APIView):

    def post(self, request):

        serializer = LogoutSerializer(
            data=request.data
        )

        if serializer.is_valid():

            serializer.save()

            return Response(
                {
                    "message": "Logout successful."
                },
                status=status.HTTP_200_OK
            )

        return Response(
            serializer.errors,
            status=status.HTTP_400_BAD_REQUEST
        )   
