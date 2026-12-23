#!/usr/bin/env python3
"""Installs a published release of the server on the machine that runs it (docs/servidor.md, «Actualizarse»; A-51).

It runs outside the server's container, as root, and the server cannot reach it: they share two folders and nothing
else. Two ways in, one file:

  boni-update X.Y.Z [COMMIT]   installs that release. An action of agent-sudo: only with the owner's one-time code.
  boni-update --check          reads the configuration, the machine and GitHub, and changes nothing. An action too.
  boni-update --watch          started with the machine, by root: finishes or undoes an update that was cut, looks for a
                               new release every hour, and hands what the app asks to agent-sudo with the code typed.

What it installs is never a file someone gives it: it looks up, in the public repository, the newest release written in
the CHANGELOG of `main`, whose own `ci` is green, and downloads that commit. A version that is not that one, or not
newer than the one running, is refused.

When it fails: before the containers are touched, everything is left as it was. After, the previous code, images and
databases come back (the databases are copied with the server stopped, before the new one first opens them; what the
failed one left is kept apart). A journal says what was under way, so a power cut is settled by the next `--watch`.

Python 3.8 and its standard library only: what the machine already has. Its text is English; the app says it in the
owner's language from the codes it writes.
"""

import fcntl
import http.client
import json
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import tarfile
import time
import urllib.request
import zlib

CONF = "/etc/boni-update.json"
PATH = "/usr/local/bin:/usr/local/sbin:/usr/bin:/usr/sbin:/bin:/sbin"
DEFAULTS = {
    "repo": "juanbonastre/boni",
    "service": "boni-calendar",
    "image": "boni-calendar-server",
    "data": "data",
    "agentSudo": ["sudo", "-n", "/usr/local/bin/agent-sudo"],
    "action": "boni-update",
    "api": "https://api.github.com",
    "raw": "https://raw.githubusercontent.com",
    "source": "https://codeload.github.com",
    # The first start of a release may move or reshape data for many minutes; nobody can see that from outside.
    "startSeconds": 1200,
    # How long the new server must go on answering before the update counts as done.
    "settleSeconds": 30,
    "retrySeconds": 15,
    "lookSeconds": 3600,
    "pollSeconds": 1,
    # Free space asked for beside the copies of the databases: the build's.
    "spareBytes": 4 * 1024 * 1024 * 1024,
}
VERSION = re.compile(r"\d{1,4}\.\d{1,4}\.\d{1,6}")
COMMIT = re.compile(r"[0-9a-f]{40}")
CODE = re.compile(r"\d{6}")
HEADING = re.compile(r"^## (\d{4}-\d{2}-\d{2})\b[^\n]*?\bserver (\d+\.\d+\.\d+)\b[^\n]*$", re.M)
START_LINE = "boni-calendar-server on http"
APPROVED = "boni-update: approved"
BUSY = "boni-update: busy"
# In an hour, from the app: codes that were not good, and looks at GitHub (which answers 60 questions an hour).
MAX_REFUSED = 5
MAX_LOOKS = 10
MAX_SOURCE = 300 * 1024 * 1024
MAX_UNPACKED = 2 * 1024 * 1024 * 1024
DATABASE = re.compile(r".+\.db(-wal|-shm)?")
HEALTH = (
    "fetch(`http://${process.env.BONI_HOST||'127.0.0.1'}:${process.env.BONI_PORT||8787}/healthz`,"
    "{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
)


class Refused(Exception):
    """The update does not go on: a code the app knows how to say, and what happened, for the log."""

    def __init__(self, code, detail=""):
        super().__init__("%s: %s" % (code, detail) if detail else code)
        self.code = code
        self.detail = detail


def say(text):
    try:
        print("%s %s" % (time.strftime("%H:%M:%S"), text), flush=True)
    except OSError:
        pass  # the terminal that started it is gone; the update goes on


def refusal(e):
    """Anything that went wrong, as a code and its detail."""
    return e if isinstance(e, Refused) else Refused("failed", repr(e))


def newer(a, b):
    return [int(n) for n in a.split(".")] > [int(n) for n in b.split(".")]


def own(path, folder=False):
    """`path` is really there, root's, and nobody else can write it: what root is about to trust."""
    s = os.lstat(path)
    kind = stat.S_ISDIR if folder else stat.S_ISREG
    if not kind(s.st_mode) or s.st_uid != os.geteuid() or s.st_mode & 0o022:
        raise Refused("not-safe", "%s must be root's, not a link, and written by nobody else" % path)


def put(tmp, path):
    """`tmp` takes the name `path`, and stays there through a power cut: the folder goes to disk too."""
    os.replace(tmp, path)
    folder = os.open(os.path.dirname(path), os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(folder)
    finally:
        os.close(folder)


def write_json(path, value, mode=0o644):
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), mode)
        json.dump(value, f)
        f.flush()
        os.fsync(f.fileno())
    put(tmp, path)


def read_json(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


class Updater:
    def __init__(self):
        own(CONF)
        given = read_json(CONF)
        if not isinstance(given, dict) or not isinstance(given.get("dir"), str):
            raise Refused("not-set-up", "%s must say at least {\"dir\": …}" % CONF)
        self.conf = dict(DEFAULTS, **given)
        self.dir = given["dir"]
        self.compose = os.path.join(self.dir, "docker-compose.yml")
        own(self.dir, folder=True)
        own(self.compose)
        self.root = os.path.join(self.dir, "update")
        self.asked = os.path.join(self.root, "in")
        self.told = os.path.join(self.root, "out")
        for d in (self.root, self.told):
            own(d, folder=True)
        self.refused = []
        self.journal = os.path.join(self.root, "journal.json")
        # The journal of an update that could be neither finished nor undone: nothing else is installed over it.
        self.broken = os.path.join(self.root, "journal-broken.json")
        self.work = os.path.join(self.root, "work")
        self.app = os.path.join(self.dir, "app")
        self.image_line = re.compile(
            r"^([ \t]*image:[ \t]*%s:)(%s)(?=[ \t]|$)" % (re.escape(self.conf["image"]), VERSION.pattern),
            re.M,
        )

    # ---------- what the app reads ----------
    def progress(self, **now):
        """`run.json`: the update under way or the last one. It keeps the id of what the app asked."""
        path = os.path.join(self.told, "run.json")
        write_json(path, dict(read_json(path) or {}, **now))

    def step(self, phase):
        say(phase)
        self.progress(phase=phase)

    # ---------- the machine ----------
    def run(self, *args, check=True, timeout=600, quiet=True, both=False):
        """`both`: what it says as an error too, in the same text. Apart otherwise: Compose warns there, and a warning
        is not the name of a container."""
        r = subprocess.run(
            args,
            cwd=self.dir,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE if quiet else None,
            stderr=(subprocess.STDOUT if both else subprocess.PIPE) if quiet else None,
            universal_newlines=True,
            errors="replace",
            timeout=timeout,
        )
        if check and r.returncode:
            raise Refused("docker", "%s: %s" % (" ".join(args[:4]), ((r.stderr or "") + (r.stdout or "")).strip()[-500:]))
        return r

    def docker_compose(self, *args, **more):
        return self.run("docker", "compose", *args, **more)

    def current(self):
        with open(self.compose) as f:
            found = self.image_line.findall(f.read())
        if len(found) != 1:
            raise Refused("no-image-line", "the compose names %d images of the server" % len(found))
        return found[0][1]

    def name_version(self, version):
        """The compose's image line, and nothing else of it, with its owner and mode."""
        with open(self.compose) as f:
            text = f.read()
        s = os.stat(self.compose)
        tmp = self.compose + ".tmp"
        with open(tmp, "w") as f:
            f.write(self.image_line.sub(lambda m: m.group(1) + version, text))
            os.fchmod(f.fileno(), stat.S_IMODE(s.st_mode))
            os.fchown(f.fileno(), s.st_uid, s.st_gid)
            f.flush()
            os.fsync(f.fileno())
        put(tmp, self.compose)

    def container(self):
        ids = self.docker_compose("ps", "-a", "-q", self.conf["service"]).stdout.split()
        return ids[0] if ids else None

    def runs(self, version):
        """The container is the one made from that version's image: Docker may have started another by itself."""
        image = "%s:%s" % (self.conf["image"], version)
        made = self.run("docker", "image", "inspect", "-f", "{{.Id}}", image, check=False).stdout.strip()
        box = self.run("docker", "inspect", "-f", "{{.Image}}", self.container() or "none", check=False).stdout.strip()
        return bool(made) and made == box

    def images(self):
        """Each image the compose names that is here, by its id: a name that does not carry the version (the
        extensions' box) moves to the new build, and going back needs the old one, kept by a name of its own."""
        out = {}
        for name in self.docker_compose("config", "--images").stdout.split():
            r = self.run("docker", "image", "inspect", "-f", "{{.Id}}", name, check=False)
            if r.returncode == 0:
                out[name] = r.stdout.strip()
                self.run("docker", "tag", out[name], "boni-update-previous:%d" % len(out))
        return out

    # ---------- GitHub: what is published ----------
    def get(self, url):
        q = urllib.request.Request(url, headers={"User-Agent": "boni-update"})
        try:
            with urllib.request.urlopen(q, timeout=30) as r:
                return r.read(20 * 1024 * 1024)
        except (OSError, ValueError, http.client.HTTPException) as e:
            raise Refused("no-github", "%s: %s" % (url, e))

    def api(self, path):
        try:
            return json.loads(self.get("%s/repos/%s/%s" % (self.conf["api"], self.conf["repo"], path)))
        except ValueError as e:
            raise Refused("no-github", str(e))

    def changelog(self, commit):
        url = "%s/%s/%s/CHANGELOG.md" % (self.conf["raw"], self.conf["repo"], commit)
        return self.get(url).decode("utf-8", "replace")

    def published(self):
        """The newest release of the server: the commit of `main` that wrote its entry in the CHANGELOG (only a release
        writes there, T-20), and whether that commit's own `ci` is green. None before the first one."""
        commits = [c["sha"] for c in self.api("commits?sha=main&path=CHANGELOG.md&per_page=20")]
        if not commits or not all(COMMIT.fullmatch(c) for c in commits):
            raise Refused("no-github", "no commits of the CHANGELOG")
        text = self.changelog(commits[0])
        entries = list(HEADING.finditer(text))
        if not entries:
            return None
        top = max(entries, key=lambda m: [int(n) for n in m.group(2).split(".")])
        date, version = top.group(1), top.group(2)
        commit = commits[0]
        for c in commits[1:]:
            if version not in [m.group(2) for m in HEADING.finditer(self.changelog(c))]:
                break
            commit = c
        end = text.find("\n## ", top.end())
        body = text[top.end() : end if end > 0 else len(text)]
        needs = re.search(r"^Needs:\n(.*?)(?=^\S[^\n]*:\n|\Z)", body, re.M | re.S)
        runs = self.api("actions/runs?event=push&per_page=50&head_sha=" + commit)["workflow_runs"]
        ci = [r for r in runs if r.get("path") == ".github/workflows/ci.yml" and r["head_sha"] == commit]
        done = bool(ci) and ci[0]["status"] == "completed"
        return {
            "version": version,
            "commit": commit,
            "date": date,
            "needs": needs.group(1).strip()[:6000] if needs else "",
            "ci": ("green" if ci[0]["conclusion"] == "success" else "red") if done else "running",
        }

    def look(self, ask=True):
        path = os.path.join(self.told, "available.json")
        out = {"at": int(time.time() * 1000), "current": self.current(), "release": None, "error": None}
        try:
            if not ask:
                raise Refused("no-github", "looked too many times this hour")
            out["release"] = self.published()
        except Refused as e:
            say("look: %s" % e)
            out["error"] = e.code
            out["release"] = (read_json(path) or {}).get("release")
        except (KeyError, TypeError, IndexError) as e:
            say("look: an answer of GitHub it does not understand: %r" % e)
            out["error"] = "no-github"
        write_json(path, out)
        return out

    def download(self, release):
        """The commit's source into `app.new`. GitHub writes the commit in the archive's own header."""
        shutil.rmtree(self.work, ignore_errors=True)
        os.mkdir(self.work, 0o700)
        path = os.path.join(self.work, "source.tgz")
        url = "%s/%s/tar.gz/%s" % (self.conf["source"], self.conf["repo"], release["commit"])
        q = urllib.request.Request(url, headers={"User-Agent": "boni-update"})
        try:
            with urllib.request.urlopen(q, timeout=60) as r, open(path, "wb") as f:
                size = 0
                while True:
                    piece = r.read(1024 * 1024)
                    if not piece:
                        break
                    size += len(piece)
                    if size > MAX_SOURCE:
                        raise Refused("bad-source", "larger than %d bytes" % MAX_SOURCE)
                    f.write(piece)
                if int(r.headers.get("Content-Length") or size) != size:
                    raise Refused("no-github", "%s: cut at %d bytes" % (url, size))
        except (OSError, ValueError, http.client.HTTPException) as e:
            raise Refused("no-github", "%s: %s" % (url, e))
        new = os.path.join(self.work, "app")
        try:
            self.unpack(path, new, release["commit"])
        except (tarfile.TarError, EOFError, OSError, ValueError, zlib.error) as e:
            raise Refused("bad-source", str(e))
        try:
            with open(os.path.join(new, "CHANGELOG.md"), encoding="utf-8") as f:
                versions = [m.group(2) for m in HEADING.finditer(f.read())]
        except OSError as e:
            raise Refused("bad-source", str(e))
        if release["version"] not in versions:
            raise Refused("bad-source", "its CHANGELOG does not name %s" % release["version"])
        os.remove(path)
        return new

    def unpack(self, path, to, commit):
        """Plain files and folders only, all under one top folder, which is dropped."""
        with tarfile.open(path, "r:gz") as tar:
            total = 0
            os.mkdir(to, 0o755)
            for m in tar:
                if tar.pax_headers.get("comment") != commit:
                    raise Refused("bad-source", "the archive is not of commit %s" % commit)
                parts = m.name.split("/")[1:]
                if not parts:
                    continue
                if m.name.startswith("/") or any(p in ("", ".", "..") for p in parts):
                    raise Refused("bad-source", "a path outside its folder")
                target = os.path.join(to, *parts)
                if m.isdir():
                    os.makedirs(target, 0o755, exist_ok=True)
                elif m.isreg():
                    total += m.size
                    if total > MAX_UNPACKED:
                        raise Refused("bad-source", "too large unpacked")
                    os.makedirs(os.path.dirname(target), 0o755, exist_ok=True)
                    with tar.extractfile(m) as src, open(target, "xb") as dst:
                        shutil.copyfileobj(src, dst, 1024 * 1024)
                    os.chmod(target, 0o755 if m.mode & 0o100 else 0o644)
                else:
                    raise Refused("bad-source", "%s is neither a file nor a folder" % m.name)

    # ---------- the databases ----------
    def databases(self, base):
        """The databases under `base`, as paths from it: the server's own and each account's store. Not the files the
        accounts keep: they are named by their content, so a release never changes one."""
        out = []
        for sub in ("", "users"):
            folder = os.path.join(base, sub)
            if os.path.islink(folder) or not os.path.isdir(folder):
                continue
            for e in os.scandir(folder):
                if DATABASE.fullmatch(e.name) and e.is_file(follow_symlinks=False):
                    out.append(os.path.join(sub, e.name))
        return sorted(out)

    def copy_file(self, src, dst):
        """A whole copy or none: it takes its name only when it is on disk, with its owner and mode. The server owns
        the folder of its databases, so nothing already there is followed or written over."""
        os.makedirs(os.path.dirname(dst), 0o700, exist_ok=True)
        tmp = dst + ".copying"
        self.drop(tmp)
        with open(os.open(src, os.O_RDONLY | os.O_NOFOLLOW), "rb") as f:
            s = os.fstat(f.fileno())
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as t:
                shutil.copyfileobj(f, t, 4 * 1024 * 1024)
                os.fchown(t.fileno(), s.st_uid, s.st_gid)
                os.fchmod(t.fileno(), stat.S_IMODE(s.st_mode))
                t.flush()
                os.fsync(t.fileno())
        put(tmp, dst)

    def room(self):
        data = os.path.join(self.dir, self.conf["data"])
        size = sum(os.path.getsize(os.path.join(data, f)) for f in self.databases(data))
        # The copy, the failed ones set aside if it goes back, and the one being put back.
        if shutil.disk_usage(self.dir).free < 3 * size + self.conf["spareBytes"]:
            raise Refused("no-room", "the copy of %d MB and the build need more free space" % (size // 1000000))

    # ---------- an update ----------
    def note(self, **more):
        j = dict(read_json(self.journal) or {}, **more)
        write_json(self.journal, j, 0o600)
        return j

    def install(self, version, commit=None):
        started = int(time.time() * 1000)
        old = self.current()
        self.progress(
            version=version, previous=old, startedAt=started, endedAt=None, outcome=None, reason=None, detail=None
        )
        try:
            self.step("checking")
            release = self.published()
            if not release or release["version"] != version or commit not in (None, release["commit"]):
                raise Refused("not-the-release", "the newest published is %s" % (release or {}).get("version"))
            if not newer(version, old):
                raise Refused("not-newer", "%s is running" % old)
            if release["ci"] != "green":
                raise Refused("ci-" + release["ci"], release["commit"])
            self.run("docker", "info")
            self.room()
            self.step("downloading")
            new = self.download(release)
            images = self.images()
        except Exception as e:  # whatever it was, nothing has been touched
            if refusal(e).code == "not-the-release":
                self.look()  # so the app shows the one there is now
            return self.end("nothing-changed", refusal(e))
        previous = "%s.bak-%s" % (self.app, old)
        shutil.rmtree(previous, ignore_errors=True)
        self.note(old=old, new=version, images=images, previous=previous)
        try:
            os.rename(self.app, previous)
            os.rename(new, self.app)
            self.name_version(version)
            self.step("building")
            self.build()
            self.step("copying")
            self.note(stopped=True)
            self.docker_compose("stop", self.conf["service"])
            self.copy_databases(version)
            self.step("starting")
            self.note(up=True)
            self.docker_compose("up", "-d", "--no-build")
            self.wait_started()
        except Exception as e:
            return self.undo(refusal(e))
        return self.installed()

    def build(self):
        """Twice at most: the machine's Docker sometimes gives up after building everything, and the second time
        everything comes from its cache (task 166)."""
        for last in (False, True):
            r = self.docker_compose("build", check=False, timeout=3600, quiet=False)
            if r.returncode == 0:
                return
            if last:
                raise Refused("build", "the images did not build, twice")
            say("the build failed; once more")
            time.sleep(self.conf["retrySeconds"])

    def before(self, version):
        return os.path.join(self.root, "before-" + version)

    def copy_databases(self, version):
        data = os.path.join(self.dir, self.conf["data"])
        copy = self.before(version)
        shutil.rmtree(copy, ignore_errors=True)
        os.mkdir(copy, 0o700)
        for f in self.databases(data):
            self.copy_file(os.path.join(data, f), os.path.join(copy, f))
        users = os.path.join(data, "users")
        if os.path.isdir(users) and not os.path.islink(users):
            os.makedirs(os.path.join(copy, "users"), 0o700, exist_ok=True)
            self.same_owner(users, os.path.join(copy, "users"))

    def same_owner(self, of, folder):
        s = os.lstat(of)
        os.chown(folder, s.st_uid, s.st_gid)
        os.chmod(folder, stat.S_IMODE(s.st_mode))

    def wait_started(self):
        """The server says its start line, answers, and goes on doing it: a container that stops or starts again on its
        own, or one that never answers, has failed."""
        restarts = None
        until = time.monotonic() + self.conf["startSeconds"]
        good = None
        told = time.monotonic()
        while True:
            box = self.container()
            state = self.run(
                "docker", "inspect", "-f", "{{.State.Running}} {{.RestartCount}} {{.State.StartedAt}}", box or "none",
                check=False,
            ).stdout.split()
            restarts = state[1] if restarts is None and len(state) == 3 else restarts
            if len(state) != 3 or state[0] != "true" or state[1] != restarts:
                raise Refused("did-not-start", "the container is %s; its last lines: %s" % (state, self.tail(box)))
            if good is None:
                log = self.run("docker", "logs", "--since", state[2], box, check=False, both=True).stdout
                if START_LINE in log and self.answers(box):
                    good = time.monotonic()
                    say("it answers; watching it for %d s" % self.conf["settleSeconds"])
            elif time.monotonic() - good >= self.conf["settleSeconds"]:
                if self.answers(box):
                    return
                good = None
            if time.monotonic() > until:
                raise Refused("did-not-answer", "its last lines: %s" % self.tail(box))
            if good is None and time.monotonic() - told > 30:
                told = time.monotonic()
                say("still starting; its last line: %s" % self.tail(box, 1))
            time.sleep(self.conf["pollSeconds"])

    def answers(self, box):
        return self.run("docker", "exec", box, "node", "-e", HEALTH, check=False, timeout=60).returncode == 0

    def tail(self, box, lines=15):
        if not box:
            return "no container"
        return self.run("docker", "logs", "--tail", str(lines), box, check=False, both=True).stdout.strip()[-1500:]

    def installed(self):
        version = (read_json(self.journal) or {}).get("new", "")
        out = self.end("installed")
        os.remove(self.journal)
        shutil.rmtree(self.work, ignore_errors=True)
        # One copy is kept, the last: the server's own daily ones are the backup.
        for name in os.listdir(self.root):
            if name.startswith("before-") and name != "before-" + version:
                shutil.rmtree(os.path.join(self.root, name), ignore_errors=True)
        return out

    def undo(self, why):
        """Back to the version before, whole. Every part can be done again: a cut here is taken up where it was."""
        say("going back: %s" % why)
        j = self.note(reason=why.code, detail=why.detail)
        self.step("undoing")
        try:
            # Done again whole after a cut, until the one before is up: Docker may have started the new one meanwhile.
            if j.get("up") and not (j.get("back") and self.runs(j["old"])):
                self.docker_compose("stop", self.conf["service"])
                self.databases_back(j["new"])
            if os.path.isdir(j["previous"]):
                shutil.rmtree(self.app, ignore_errors=True)
                os.rename(j["previous"], self.app)
            self.name_version(j["old"])
            for name, image in j["images"].items():
                self.run("docker", "tag", image, name)
            # Before the server was stopped, no container was touched: the old one goes on as it was.
            if j.get("stopped"):
                self.docker_compose("up", "-d", "--no-build")
                self.note(back=True)
                self.wait_started()
        except Exception as e:
            say("going back failed: %r" % e)
            out = self.end("broken", Refused(why.code, "%s · going back: %s" % (why.detail, e)))
            # Set apart, so the watcher does not stop and start the server again and again.
            put(self.journal, self.broken)
            return out
        out = self.end("rolled-back" if j.get("stopped") else "nothing-changed", why)
        os.remove(self.journal)
        shutil.rmtree(self.work, ignore_errors=True)
        return out

    def databases_back(self, version):
        """The databases of before the update in their place; the ones the failed version left, copied to `failed-…`.
        The server is stopped, but it owns `data`: what is there may be a link it left."""
        data = os.path.join(self.dir, self.conf["data"])
        copy = self.before(version)
        kept = self.databases(copy)
        if not (read_json(self.journal) or {}).get("setAside"):
            failed = os.path.join(self.root, "failed-" + version)
            try:
                for name in os.listdir(self.root):
                    if name.startswith("failed-"):
                        shutil.rmtree(os.path.join(self.root, name), ignore_errors=True)
                os.mkdir(failed, 0o700)
                for f in self.databases(data):
                    self.copy_file(os.path.join(data, f), os.path.join(failed, f))
            except OSError as e:
                say("what the failed version left could not be kept: %r" % e)  # going back matters more
            self.note(setAside=True)
        users = os.path.join(data, "users")
        if os.path.isdir(os.path.join(copy, "users")) and (os.path.islink(users) or not os.path.isdir(users)):
            self.drop(users)
            os.mkdir(users, 0o700)
            self.same_owner(os.path.join(copy, "users"), users)
        for f in self.databases(data):
            if f not in kept:
                os.unlink(os.path.join(data, f))
        for f in kept:
            self.copy_file(os.path.join(copy, f), os.path.join(data, f))

    def end(self, outcome, why=None):
        now = {
            "phase": "done",
            "outcome": outcome,
            "endedAt": int(time.time() * 1000),
            "reason": why.code if why else None,
            "detail": why.detail[-1500:] if why else None,
        }
        # The version running first: once the app reads that it ended, it asks no more.
        available = os.path.join(self.told, "available.json")
        write_json(available, dict(read_json(available) or {}, current=self.current()))
        self.progress(**now)
        say("boni-update result: outcome=%s reason=%s current=%s" % (outcome, now["reason"], self.current()))
        if why and why.detail:
            say(why.detail)
        return {"installed": 0, "nothing-changed": 3, "rolled-back": 4}.get(outcome, 5)

    def recover(self):
        """An update that was cut (the power, a kill): the new version if it is up and well, or the one before."""
        j = read_json(self.journal)
        if j is None:
            # Before the journal nothing is touched, but the app would wait for it for ever.
            now = read_json(os.path.join(self.told, "run.json"))
            if now and now.get("outcome") is None:
                self.end("nothing-changed", Refused("cut", "it stopped before changing anything"))
            return
        say("an update to %s was cut" % j.get("new"))
        while self.run("docker", "info", check=False).returncode:
            time.sleep(5)
        cut = Refused(j.get("reason") or "cut", j.get("detail") or "the machine or the update stopped halfway")
        if j.get("up") and not j.get("reason"):
            try:
                if not self.runs(j["new"]):
                    raise cut
                self.wait_started()
                self.installed()
                return
            except Exception as e:
                cut = refusal(e)
        self.undo(cut)

    def lock(self):
        f = open(os.path.join(self.root, "lock"), "w")
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            f.close()
            return None
        return f

    # ---------- what the app asks ----------
    def request(self):
        """What the server left in `in/`, taken away as it is read. The server writes that folder, so nothing in it is
        trusted: not a link, not a pipe, small, recent, and only the few words it may say."""
        path = os.path.join(self.asked, "request.json")
        try:
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except FileNotFoundError:
            return None
        except OSError:
            self.drop(path)
            return None
        s = os.fstat(fd)
        raw = os.read(fd, 4096) if stat.S_ISREG(s.st_mode) else b""
        os.close(fd)
        self.drop(path)
        if time.time() - s.st_mtime > 60:
            return None
        try:
            q = json.loads(raw.decode("utf-8"))
        except ValueError:
            return None
        if not isinstance(q, dict) or not re.fullmatch(r"[0-9a-f-]{36}", str(q.get("id"))):
            return None
        if q.get("ask") == "look":
            return {"ask": "look"}
        rules = {"version": VERSION, "commit": COMMIT, "code": CODE}
        if q.get("ask") != "install" or any(not r.fullmatch(str(q.get(k))) for k, r in rules.items()):
            return None
        return {"ask": "install", "id": q["id"], **{k: str(q[k]) for k in rules}}

    def drop(self, path):
        try:
            os.unlink(path)
        except IsADirectoryError:
            shutil.rmtree(path, ignore_errors=True)
        except OSError:
            pass

    def ask_agent_sudo(self, q):
        """The code goes to agent-sudo, which alone knows whether it is good; this never does the update itself."""
        if os.path.exists(self.broken):
            self.progress(id=q["id"])  # the last one is still to be looked at: that is what the app goes on saying
            return
        self.progress(
            id=q["id"], version=q["version"], previous=self.current(), phase="code", outcome=None, reason=None,
            detail=None, startedAt=int(time.time() * 1000), endedAt=None,
        )
        now = time.monotonic()
        self.refused = [t for t in self.refused if now - t < 3600]
        if len(self.refused) >= MAX_REFUSED:
            # The server writes the requests: it must not be able to try codes until one is good.
            self.end("nothing-changed", Refused("too-many-codes"))
            return
        command = [*self.conf["agentSudo"], "run", q["code"], self.conf["action"], q["version"], q["commit"]]
        approved = busy = missing = False
        last = ""
        with open(os.path.join(self.root, "last.log"), "w") as log:
            os.fchmod(log.fileno(), 0o600)
            try:
                p = subprocess.Popen(
                    command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                    universal_newlines=True, errors="replace", cwd="/",
                )
                for line in p.stdout:
                    line = line.replace(q["code"], "······")
                    approved = approved or line.strip() == APPROVED
                    busy = busy or line.strip() == BUSY
                    last = line.strip() or last
                    log.write(line)
                    log.flush()
                p.wait()
            except OSError as e:
                last = str(e)
                missing = True
        if busy or missing:
            self.end("nothing-changed", Refused("busy" if busy else "failed", last[-300:]))
        elif not approved:
            self.refused.append(now)
            self.end("refused", Refused("code", last[-300:]))

    def watch(self):
        looked = None
        looks = []
        while True:
            try:
                held = self.lock()
                if held:
                    with held:
                        self.recover()
                q = self.request()
                if q and q["ask"] == "install":
                    self.ask_agent_sudo(q)
                due = looked is None or time.monotonic() - looked > self.conf["lookSeconds"]
                if due or (q and q["ask"] == "look"):
                    looked = time.monotonic()
                    looks = [t for t in looks if looked - t < 3600] + [looked]
                    self.look(ask=due or len(looks) <= MAX_LOOKS)
            except Exception as e:  # noqa: BLE001 — the watcher outlives whatever one round meets
                say("watch: %r" % e)
                time.sleep(10 * self.conf["pollSeconds"])
            time.sleep(self.conf["pollSeconds"])


def main(args):
    os.umask(0o022)
    os.environ["PATH"] = PATH
    for s in (signal.SIGHUP, signal.SIGPIPE):
        signal.signal(s, signal.SIG_IGN)  # a terminal or an ssh that goes away does not cut an update
    u = Updater()
    if args == ["--watch"] and "AGENT_SUDO_USER" not in os.environ:
        u.watch()
    if args == ["--check"]:
        release = u.published()
        u.docker_compose("config", "--images")
        if not u.runs(u.current()):
            raise Refused("docker", "the container is not of the version the compose names")
        u.room()
        say("running %s; newest published: %s" % (u.current(), json.dumps(dict(release or {}, needs="…"))))
        return 0
    if len(args) not in (1, 2) or not VERSION.fullmatch(args[0]) or (len(args) == 2 and not COMMIT.fullmatch(args[1])):
        print("boni-update X.Y.Z [COMMIT] | --check", file=sys.stderr)
        return 2
    held = u.lock()
    for _ in range(20):  # the watcher holds it for an instant at each round
        if held:
            break
        time.sleep(0.1)
        held = u.lock()
    if not held or os.path.exists(u.journal):
        print(BUSY, flush=True)
        return 2
    if os.path.exists(u.broken):
        say("the last update could be neither finished nor undone: look at it first, then remove %s" % u.broken)
        return 2
    print(APPROVED, flush=True)
    with held:
        return u.install(*args)


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Refused as e:
        say(str(e))
        sys.exit(1)
