"""Mirror third-party images into ECR by the digest in images.lock.json (AC-012-15).

  mirror-images.py LOCK REGISTRY          copy any missing digest; fail if upstream no longer matches the lock
  mirror-images.py --ref LOCK NAME REGISTRY   print the mirrored reference for NAME
"""
import json
import subprocess
import sys


def digest_of(ref):
    out = subprocess.run(["docker", "buildx", "imagetools", "inspect", ref, "--format", "{{json .Manifest}}"],
                         check=True, capture_output=True, text=True).stdout
    return json.loads(out)["digest"]


def main(argv):
    if argv[0] == "--ref":
        lock = json.load(open(argv[1]))[argv[2]]
        print(f"{argv[3]}/{lock['mirror']}@{lock['digest']}")
        return
    lock, registry = json.load(open(argv[0])), argv[1]
    for name, img in lock.items():
        target = f"{registry}/{img['mirror']}@{img['digest']}"
        try:
            digest_of(target)
            print(f"{name}: already mirrored")
            continue
        except subprocess.CalledProcessError:
            pass
        upstream = digest_of(img["upstream"])
        if upstream != img["digest"]:
            print(f"::error::{name}: upstream {img['upstream']} is {upstream}, lock says {img['digest']}")
            raise RuntimeError(f"{name}: upstream digest doesn't match images.lock.json")
        tag = img["upstream"].rsplit(":", 1)[1]
        subprocess.run(["docker", "buildx", "imagetools", "create", "--tag", f"{registry}/{img['mirror']}:{tag}",
                        f"{img['upstream'].rsplit(':', 1)[0]}@{img['digest']}"], check=True)
        print(f"{name}: mirrored {img['digest']}")


if __name__ == "__main__":
    main(sys.argv[1:])  # an uncaught error exits non-zero
