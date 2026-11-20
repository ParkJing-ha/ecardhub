"""Full FR validation on a separate PostgreSQL test database, never live delivery."""
from copy import deepcopy
from .settings import *  # noqa: F403

DATABASES = deepcopy(DATABASES)  # noqa: F405
DATABASES["default"]["TEST"] = {"NAME": f"test_ecardhub_fr_{os.getpid()}"}  # noqa: F405
DATABASES["default"]["OPTIONS"] = {"connect_timeout": 5}
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
EMAIL_HOST_PASSWORD = ""
NEXTSMS_ACCESS_TOKEN = ""
NEXTSMS_USERNAME = ""
NEXTSMS_PASSWORD = ""
NEXTSMS_TEST_MODE = True
SECURE_SSL_REDIRECT = False
