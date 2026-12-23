
from dotenv import load_dotenv
import os
import urllib.request
import urllib.error

load_dotenv(override=True)

key = os.getenv("GEMINI_API_KEY", "").strip()

if not key:
    print("ERROR: API key not found")
else:
    url = "https://generativelanguage.googleapis.com/v1beta/models"

    request = urllib.request.Request(
        url,
        headers={"x-goog-api-key": key}
    )

    try:
        response = urllib.request.urlopen(request, timeout=20)
        print("HTTP STATUS:", response.status)
        print("Google accepts the API key!")

    except urllib.error.HTTPError as error:
        print("HTTP STATUS:", error.code)
        print(error.read().decode()[:1000])

    except Exception as error:
        print("ERROR:", str(error))
