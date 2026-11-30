---
title: "Use an AI agent to debug immurok, and to add your own features"
date: 2026-11-21
description: "All of immurok's code is public and its logs stay on your machine. That makes an AI coding agent a good first stop when something misbehaves, or when you want a feature we don't ship. Here is the setup and the prompt we recommend."
tags: ["guide", "ai-agents"]
slug: "use-an-ai-agent-to-debug-and-extend-immurok"
---

When immurok does something odd on your machine, the fastest help is often not us. It is an AI agent sitting in your terminal, with the source code on one side and your logs on the other.

This works because of two things. All of our code is [public on GitHub](https://github.com/immurok). And the apps write plain text logs to your own disk. An agent can read both, and it can run commands to check its guesses. We can't do any of that from a support inbox.

## Use an agent, not a chat window

Use a tool that runs on your computer: Claude Code, Codex CLI, Cursor in agent mode, or anything similar. A chat page in a browser is the wrong tool here. It can't see your logs, it can't open the repo, and it will guess how immurok works. The guess is usually wrong.

Setup takes a minute. Clone the repo for your platform and start the agent inside it:

```bash
git clone https://github.com/immurok/app-macos      # macOS app and PAM module
git clone https://github.com/immurok/app-linux-rs   # Linux daemon, PAM, GUI
git clone https://github.com/immurok/app-win        # Windows app and Credential Provider
```

Clone [firmware](https://github.com/immurok/firmware) next to it if the problem looks like it is on the device side.

## A prompt to start with

Paste this, then describe your problem underneath.

```text
I use immurok, a Bluetooth fingerprint key. This folder is the source of its
app for my OS. Help me find out why it misbehaves on this machine.

Rules:
- Read the code and my logs before you guess. Tell me which file or log line
  each conclusion comes from.
- Say clearly what is proven and what is only likely.
- Start read-only. Ask me before you change files, restart services, or run
  anything with sudo.
- Do not touch /etc/pam.d or the macOS authorization database.
- Never print passwords, keys or tokens. If a log contains one, mask it.

Logs:
- macOS:   ~/Library/Logs/immurok/immurok.log
- Linux:   /var/log/immurok/daemon.log
- Windows: C:\ProgramData\immurok\logs\

The problem: <what you did, what you expected, what happened, and when>
```

The last line matters most. "Unlock is flaky" gives the agent nothing. "At 16:45 I woke the Mac, touched the sensor, and the LED stayed on for half a minute" gives it a timestamp to search for.

## Debugging a problem on your machine

That last example is real. It happened to us this week. The agent went to the log and found it empty: a disk cleaner had deleted the log folder a day earlier, and the app never recreated it. So it rebuilt the timeline from the system log instead, found about 210 request and reply pairs in 27 seconds, and traced them to a count field that is read without an upper bound. We fixed the bound and the log folder. The cause is still marked "most likely", because the original log is gone. A good agent tells you that.

A few habits make this go well:

- **Reproduce first.** Trigger the problem, note the time, then ask.
- **Let it read before it acts.** Most answers are already in the log.
- **Keep permissions tight.** Don't give an agent passwordless sudo. If you have the device, wrap privileged commands with [`imk run --agent`](/blog/fingerprint-gate-for-ai-agents/) so each one needs your finger.
- **Check its work.** Ask where in the code a claim comes from, and open that file.

## Let it write the issue

If the agent finds a real bug, ask it to draft a GitHub issue. A good one has:

- your OS version, app version and firmware version
- the steps to reproduce
- the log lines around the failure, with names, emails and anything secret removed
- the file and function it suspects, and why

Read the draft before you post it. Then open it on the repo it belongs to: [app-macos](https://github.com/immurok/app-macos/issues), [app-linux-rs](https://github.com/immurok/app-linux-rs/issues), [app-win](https://github.com/immurok/app-win/issues) or [firmware](https://github.com/immurok/firmware/issues). Issues like this get fixed fast, because most of the investigation is already done.

## Add your own feature

The apps are Apache 2.0. Fork one, tell the agent what you want, and let it build and run the result on your machine. Want a different timeout, another password manager in the unlock list, a new CLI command? These are small changes for an agent that can read the whole codebase. The firmware and hardware are public too, under BSL 1.1, so you can patch and flash your own unit. Start with the apps. They are much easier to test.

## We don't accept pull requests. We do read issues.

Please don't send PRs. We will close them without merging.

The reason is simple. This is a security product, and every change goes through our own review and a test run on real hardware before it ships. The public repos are also mirrors of a private one, so a merge on GitHub would not land anywhere useful.

Issues are different. Bug reports, feature ideas and "here is what I changed in my fork and why" are all welcome, and we read every one. If your change fits the product, we will build it ourselves. If it doesn't, your fork keeps working. That is what the licence is for.
