# Security policy

[日本語](SECURITY.ja.md) · This English text is the main version; the Japanese version follows it, and where they differ, this text holds.

## Reporting a vulnerability

Please report security vulnerabilities privately through GitHub's private vulnerability reporting: open the **Security** tab of [this repository](https://github.com/kurochan001/kirimasim-vscode) and choose **Report a vulnerability**. Do not open a public issue for a security problem.

We will acknowledge the report, investigate, and coordinate a fix and disclosure with you.

## Scope

This policy covers the extension and its Python reader service. Report a vulnerability in the simulator under the [security policy of kirimasim](https://github.com/kurochan001/kirimasim/blob/main/SECURITY.md). If you are not sure where a problem belongs, report it here.

## Supported versions

Fixes go to the `main` branch and into the next [release](https://github.com/kurochan001/kirimasim-vscode/releases). Only the latest release is supported. VS Code does not update an extension that was installed from a file, so [install the new VSIX](README.md#installing) yourself.

When reporting a vulnerability, include the version of the extension, or the commit from `git rev-parse HEAD` if you built it yourself, the version of VS Code and the operating system of the extension host. Remove personal data and local paths from logs, and do not attach designs, results or waveforms of a real project.
