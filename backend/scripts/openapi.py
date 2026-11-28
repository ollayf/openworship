import json
import sys

from app.main import create_app

json.dump(create_app().openapi(), sys.stdout, indent=2, sort_keys=False)
sys.stdout.write("\n")
