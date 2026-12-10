---
title: "Cameras in a space"
slug: "cameras-in-a-space"
order: 1008
section: "Features"
parent: "currents"
template: doc
status: published
nav: sidebar
excerpt: "Your own cameras can appear inside a space as entities -- the same small, linked things that everything you know is made of: people, places, documents, cameras."
generated: "docs-kb"
---

# Cameras in a space

> **Functional** — built and working, with rough edges still being smoothed.

Your own cameras can appear inside a space as entities -- the same small, linked things that everything you know is made of: people, places, documents, cameras. Because a camera is an entity like any other, you can relate it to everything else in the space: the room it watches, the person it belongs to, the place it guards. To make this work you need go2rtc, a small free program running on your own computer. Home cameras send video in a format browsers cannot play (often called RTSP); go2rtc reads that video from your cameras and re-sends it in a format a browser can play. Your camera addresses and passwords stay in go2rtc's own settings file, never in Reckons.AI -- the app never sees them. To show a camera, add a fact naming the camera's go2rtc stream name (the short label go2rtc gives each camera feed, such as front-door) with the live-stream predicate (the fact type that means this camera's video comes from that stream). The camera's marker in the space then shows a picture of what the camera sees, refreshed every minute, together with the time the picture was taken. To watch live, open the camera, or press Watch live in its details: only one camera plays at a time, and closing it stops the stream. The address of go2rtc is entered in Settings, Integrations, Cameras (go2rtc); the usual address is http://localhost:1984, which means go2rtc runs on the same computer as the app. A plain page listing every go2rtc stream -- no navigation -- lives at /cameras.

<p class="derived">This is built and working.</p>

## Why it is this way

**Honest Note**

Live video needs a browser feature for playing streamed video; without it a browser says it cannot play rather than showing video, which is what an iPhone's browser does. go2rtc must be running on the same computer -- it does not start by itself. Battery cameras usually cannot stream at all: they send short clip files instead of live video, and receiving those clips is not built yet. Detection, rules and notices are being built: trigger rules exist under the hood, but nothing notifies you yet.
