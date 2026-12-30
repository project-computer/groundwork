# VetCare mobile companion

Expo SDK 59 (React Native + Expo Router) app purpose-built for capture: active
floor visits, QR handoff from the desktop, camera photos compressed to WebP,
voice notes, and a resilient media upload queue backed by expo-sqlite and
expo-file-system.

Dependencies are pinned to the SDK 59 bundle. After changing them, verify with:

```bash
cd apps/mobile
pnpm exec expo install --check
pnpm dlx expo-doctor
```

```bash
pnpm --filter @vetcare/mobile dev
```

Set `EXPO_PUBLIC_API_URL` to the API reachable from the device (the desktop's
LAN address, not `localhost`, when running on a phone):

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.20:8787 pnpm --filter @vetcare/mobile dev
```

Screens live in `app/` (Expo Router), persistence in `src/storage/`, and the
presign → upload → confirm pipeline in `src/services/media-uploader.ts`.
