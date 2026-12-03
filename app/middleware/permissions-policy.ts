import { responseHeaders } from "./response-headers.ts"

const deniedPermissions = [
  "accelerometer",
  "ambient-light-sensor",
  "autoplay",
  "battery",
  "camera",
  "display-capture",
  "document-domain",
  "encrypted-media",
  "execution-while-not-rendered",
  "execution-while-out-of-viewport",
  "fullscreen",
  "gamepad",
  "geolocation",
  "gyroscope",
  "layout-animations",
  "legacy-image-formats",
  "magnetometer",
  "microphone",
  "midi",
  "navigation-override",
  "oversized-images",
  "payment",
  "picture-in-picture",
  "publickey-credentials-get",
  "speaker-selection",
  "sync-xhr",
  "unoptimized-images",
  "unsized-media",
  "usb",
  "screen-wake-lock",
  "web-share",
  "xr-spatial-tracking",
]

export const permissionsPolicyHeaders = {
  "Permissions-Policy": deniedPermissions.map((permission) => `${permission}=()`).join(", "),
}

export const permissionsPolicy = responseHeaders(permissionsPolicyHeaders)
