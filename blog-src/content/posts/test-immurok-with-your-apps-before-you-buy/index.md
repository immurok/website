---
title: "Test immurok with your apps before you buy"
date: 2026-11-30T00:00:00+08:00
description: "The immurok Mac app can now simulate a fingerprint touch. Install the free app, click Test, and see whether it unlocks 1Password, Bitwarden, or your own app. No device needed."
tags: ["product", "macos"]
slug: "test-immurok-with-your-apps-before-you-buy"
---

The question we get most before an order is "will it unlock the app I use?" Until now the honest answer was "buy one and find out." That's not good enough.

So the Mac app (1.6.13 and later) has a Test button. It pretends you touched the sensor and runs the real unlock on one item. You don't need the device. You don't need to pair anything or enroll a finger.

Here's how to try it. It takes about five minutes.

## 1. Install the app

Download the Mac app from [https://immurok.com/download](https://immurok.com/download) and open it. The setup guide will ask you to pair a device. Click **Later**.

When the app asks for Accessibility permission, grant it. That's how it finds password fields and fills them in.

## 2. Add a password auto-fill item

Open the **Automation** tab. This is where you tell immurok which password to fill in, and where, when you touch the sensor. It can be any third-party app or browser extension.

App Store, Passwords, 1Password, and the Bitwarden browser extension are built in. Flip the switch on the one you want.

For anything else, click **Add**. Use **Pick target** and click the password field of your app, or use **Select App**. Pick how the form gets submitted and save.

![The Add injection item dialog with Pick target, Select App, and a submit method menu](add-item.png)

Either way, the app asks for the password it should fill in, for example your 1Password account password. It's stored in the macOS Keychain on your Mac. Turn the switch off later and it's deleted.

Browser extensions work in Chrome, Brave, Edge, and Arc. Safari and Firefox extensions aren't supported yet.

## 3. Open the target app or extension

The test needs a real password prompt to work on. Open the app or the browser extension and get it to the point where it asks for its password. For 1Password or Bitwarden, that means the lock screen. Leave the prompt open.

![The 1Password lock screen with an empty password field](unlock-prompt.png)

## 4. Hover the item and click Test

Go back to the Automation tab and move the mouse over the item. A **Test** button shows up on the right.

![The Automation tab with the mouse over the 1Password item, showing a Test button](test-button.png)

Click it. The app looks for the unlock prompt on its own. It brings the target app to the front, fills in the password, and submits it. You'll see windows switch for a second or two. That's normal.

![The 1Password item showing "Looking for the unlock prompt of 1Password…" with a Cancel button](test-searching.png)

## 5. Read the result

A few seconds later the app comes back and tells you what happened.

Green means the password went in and the prompt went away. With a real device, one touch does exactly this.

![The 1Password item with a green message: password filled in and submitted, the prompt is gone, so this item works](test-success.png)

Orange means something didn't work. There are two cases:

- **No unlock prompt found.** The app couldn't see a password field. Check that the password prompt is open and the field is ready for typing, then try again.
- **The prompt is still there.** The password went in but the app stayed locked. Usually the saved password is wrong.

![The 1Password item with an orange message: no unlock prompt found in 15 seconds](test-not-found.png)

## What the test does and doesn't tell you

The Test button runs the same code a real touch runs. If it goes green, that app will unlock with immurok.

It covers the Automation items only. Screen unlock and `sudo` work in a different way and need the device, so they aren't part of this test.

If your app passes, you can order at [https://immurok.com](https://immurok.com). If it doesn't, write to support@immurok.com and tell us which app. We'd like to know before you spend anything.
