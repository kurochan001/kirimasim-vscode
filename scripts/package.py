"""Build the VSIX from the compiled extension, with the standard library alone.

npm run package compiles the extension and writes kirimasim-vscode-<version>.vsix into the root.
With --check, which check.sh uses, the package is only built in memory and checked.
A VSIX is a ZIP archive with a manifest. Its entries carry no time, so equal files give equal contents.
"""

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
import sys
from xml.sax.saxutils import escape, quoteattr
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PAGE = "docs/extension-page.md"
ELK = ("package.json", "LICENSE.md", "lib/elk-api.js", "lib/elk-worker.min.js")
TYPES = {".css": "text/css", ".js": "application/javascript", ".json": "application/json", ".md": "text/markdown",
         ".py": "application/octet-stream", ".svg": "image/svg+xml", ".txt": "text/plain", ".vsixmanifest": "text/xml"}
LINK = re.compile(r"(!?)\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\(([^()\s]+)\)")


def require(ok, description):
    if not ok:
        raise RuntimeError(description)


def load(name):
    return json.loads((ROOT / name).read_text("utf-8"))


def documentation_ref(version, changelog):
    """Development VSIX files can still have the previous release's version."""
    pending = re.search(r"^## Unreleased[ \t]*\n(.*?)(?=^## |\Z)", changelog, re.M | re.S)
    return "main" if pending and pending[1].strip() else f"v{version}"


def page(name, repository, ref):
    """A document for the extension view of VS Code, which cannot follow links relative to the repository."""
    base = posixpath.dirname(name)

    def absolute(match):
        mark, text, target = match.groups()
        text = LINK.sub(absolute, text)
        if not re.match(r"[a-z]+:|#", target):
            path, _, fragment = target.partition("#")
            path = posixpath.normpath(posixpath.join(base, path))
            require((ROOT / path).exists(), f"{name}: no file {path}")
            target = f"{repository}/{'raw' if mark else 'blob'}/{ref}/{path}" + (f"#{fragment}" if fragment else "")
        # VS Code and the Marketplace show no SVG from such a page.
        require(not (mark and target.partition("#")[0].endswith(".svg")), f"{name}: SVG image {target}")
        return f"{mark}[{text}]({target})"

    return LINK.sub(absolute, (ROOT / name).read_text("utf-8")).encode()


def collect(package):
    """Every file of the package by its name below extension/. Nothing is taken in only because it exists."""
    version, repository = package["version"], package["repository"]["url"]
    files = {"package.json": "package.json", "LICENSE.txt": "LICENSE", "service/main.py": "service/main.py"}
    files |= {f"node_modules/elkjs/{name}": f"node_modules/elkjs/{name}" for name in ELK}
    # Compiled files of sources that no longer exist can still be in out/.
    files |= {f"out/src/{source.stem}.js": f"out/src/{source.stem}.js" for source in (ROOT / "src").glob("*.ts")}
    for pattern in ("package.nls*.json", "l10n/*.json", "media/*.svg", "media/schematic/*.*", "media/spice/*.*", "media/waves/*.*", "syntaxes/*.json", "service/kirimasim_reader/**/*.py"):
        found = [path.relative_to(ROOT).as_posix() for path in ROOT.glob(pattern)]
        require(found, f"nothing matches {pattern}")
        files |= {name: name for name in found}
    contents = {}
    for name, source in files.items():
        require((ROOT / source).is_file(), f"{source} is missing. Run npm ci and npm run compile first")
        contents[name] = (ROOT / source).read_bytes()
    ref = documentation_ref(version, (ROOT / "CHANGELOG.md").read_text("utf-8"))
    contents["readme.md"] = page(PAGE, repository, ref)
    contents["changelog.md"] = page("CHANGELOG.md", repository, ref)
    return contents


def check(package, contents):
    version = package["version"]
    lock, elk = load("package-lock.json"), load("node_modules/elkjs/package.json")
    reader = re.search(r'^VERSION = "(.+)"$', (ROOT / "service/kirimasim_reader/__init__.py").read_text("utf-8"), re.M)
    for name, other in (("package-lock.json", lock["version"]), ("its first package", lock["packages"][""]["version"]),
                        ("the reader service", reader and reader[1])):
        require(other == version, f"package.json has version {version}, {name} has {other}")
    require(package["dependencies"] == {"elkjs": elk["version"]}, f"elkjs {elk['version']} is not the one of package.json")
    require(f"## {version} " in (ROOT / "CHANGELOG.md").read_text("utf-8"), f"CHANGELOG.md has no section for {version}")
    contributes = package["contributes"]
    named = [package["main"], *(c["icon"] for c in contributes["viewsContainers"]["activitybar"]),
             *(c["configuration"] for c in contributes["languages"]), *(c["path"] for c in contributes["grammars"])]
    for name in named:
        require(posixpath.normpath(name) in contents, f"package.json names {name}, which is not in the package")
    for name, data in contents.items():
        require(not re.search(rb"/(Users|home)/\w", data), f"{name} contains a path of a home directory")
        require(PurePosixPath(name).suffix in TYPES, f"{name} has no content type")


def manifest(package):
    text = load("package.nls.json")
    shown = lambda key: text[package[key].strip("%")] if package[key].startswith("%") else package[key]
    repository = package["repository"]["url"]
    properties = {
        "Microsoft.VisualStudio.Code.Engine": package["engines"]["vscode"],
        "Microsoft.VisualStudio.Code.ExtensionDependencies": "",
        "Microsoft.VisualStudio.Code.ExtensionPack": "",
        "Microsoft.VisualStudio.Code.ExtensionKind": ",".join(package["extensionKind"]),
        "Microsoft.VisualStudio.Code.LocalizedLanguages": "",
        "Microsoft.VisualStudio.Code.EnabledApiProposals": "",
        "Microsoft.VisualStudio.Code.ExecutesCode": "true",
        "Microsoft.VisualStudio.Services.Links.Source": repository + ".git",
        "Microsoft.VisualStudio.Services.Links.Getstarted": repository + ".git",
        "Microsoft.VisualStudio.Services.Links.GitHub": repository + ".git",
        "Microsoft.VisualStudio.Services.Links.Support": repository + "/issues",
        "Microsoft.VisualStudio.Services.Links.Learn": repository + "#readme",
        "Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown": "true",
        "Microsoft.VisualStudio.Services.Content.Pricing": "Free",
    }
    assets = {"Microsoft.VisualStudio.Code.Manifest": "package.json",
              "Microsoft.VisualStudio.Services.Content.Details": "readme.md",
              "Microsoft.VisualStudio.Services.Content.Changelog": "changelog.md",
              "Microsoft.VisualStudio.Services.Content.License": "LICENSE.txt"}
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011"'
        ' xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">',
        "  <Metadata>",
        f'    <Identity Language="en-US" Id={quoteattr(package["name"])} Version={quoteattr(package["version"])}'
        f' Publisher={quoteattr(package["publisher"])} />',
        f"    <DisplayName>{escape(shown('displayName'))}</DisplayName>",
        f'    <Description xml:space="preserve">{escape(shown("description"))}</Description>',
        f"    <Tags>{escape(','.join(package['keywords']))}</Tags>",
        f"    <Categories>{escape(','.join(package['categories']))}</Categories>",
        "    <GalleryFlags>Public</GalleryFlags>",
        "    <Properties>",
        *(f"      <Property Id={quoteattr(name)} Value={quoteattr(value)} />" for name, value in properties.items()),
        "    </Properties>",
        "    <License>extension/LICENSE.txt</License>",
        "  </Metadata>",
        '  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>',
        "  <Dependencies />",
        "  <Assets>",
        *(f'    <Asset Type="{name}" Path="extension/{path}" Addressable="true" />' for name, path in assets.items()),
        "  </Assets>",
        "</PackageManifest>",
    ]
    return "\n".join(lines) + "\n"


def build(package, contents):
    types = "".join(f'<Default Extension="{suffix}" ContentType="{kind}"/>' for suffix, kind in TYPES.items())
    entries = {"extension.vsixmanifest": manifest(package).encode(),
               "[Content_Types].xml": ('<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns='
                                       f'"http://schemas.openxmlformats.org/package/2006/content-types">{types}</Types>\n').encode()}
    entries |= {f"extension/{name}": contents[name] for name in sorted(contents)}
    target = io.BytesIO()
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in entries.items():
            info = zipfile.ZipInfo(name)
            info.create_system, info.external_attr = 3, 0o100644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data)
    listing = "".join(f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in entries.items())
    return target.getvalue(), hashlib.sha256(listing.encode()).hexdigest(), len(entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="build and check the package without writing it")
    parser.add_argument("--out", type=Path, default=ROOT, help="directory for the package (default: the root)")
    args = parser.parse_args()
    package = load("package.json")
    contents = collect(package)
    check(package, contents)
    data, digest, count = build(package, contents)
    # The compression depends on the zlib of the interpreter, the digest of the contents does not.
    name = f"{package['name']}-{package['version']}.vsix"
    print(f"{name}: {count} files, {len(data)} bytes, contents SHA-256 {digest}")
    if not args.check:
        (args.out / name).write_bytes(data)
        print(f"{hashlib.sha256(data).hexdigest()}  {name}")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError) as error:
        sys.exit(f"package.py: {error}")
