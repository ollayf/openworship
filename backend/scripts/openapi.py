import json
import os
import sys


def main() -> None:
    os.environ["OW_MODE"] = "local"
    from app.main import create_app

    json.dump(create_app().openapi(), sys.stdout, indent=2, sort_keys=False)
    sys.stdout.write("\n")


main()
