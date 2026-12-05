# Web implementation

Recommended public files:

```text
public/
  favicon.ico
  favicon.svg
  favicon-16x16.png
  favicon-32x32.png
  apple-touch-icon.png
  android-chrome-192x192.png
  android-chrome-512x512.png
  manifest.webmanifest
```

Copy the tags from `web/favicon-example.html` into the document `<head>`.

For an Electron build, use the 512/1024 app PNG as the source for platform-specific icon generation. Keep the SVG as the canonical source asset.
