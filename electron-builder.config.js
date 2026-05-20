const releaseRepo = process.env.APP_UPDATE_REPO || process.env.GITHUB_REPOSITORY || "";
const [releaseOwner, releaseName] = releaseRepo.split("/");
const validRepoPart = /^[A-Za-z0-9_.-]+$/;
const publish = releaseOwner && releaseName && validRepoPart.test(releaseOwner) && validRepoPart.test(releaseName)
  ? { publish: { provider: "github", owner: releaseOwner, repo: releaseName } }
  : {};
const unsignedMacBuild = process.env.CSC_IDENTITY_AUTO_DISCOVERY === "false";
const macSigning = {
  hardenedRuntime: !unsignedMacBuild,
  entitlements: "build/entitlements.mac.plist",
  entitlementsInherit: "build/entitlements.mac.plist",
};

/**
 * @type {import('electron-builder').Configuration}
 */
export default {
  appId: "com.huy.livetranslator",
  productName: "Live Translator",
  npmRebuild: false,
  afterPack: "./scripts/afterPack.js",
  directories: {
    output: "release",
    buildResources: "build",
  },
  files: [
    "dist/**/*",
    "src/**/*",
    "electron/**/*",
    "package.json",
    "!node_modules/**/{test,tests,__tests__,spec,specs}/**",
    "!node_modules/**/*.map",
    "!node_modules/**/*.ts",
    "!node_modules/**/*.d.ts",
    "!node_modules/**/README*",
    "!node_modules/**/CHANGELOG*",
    "!node_modules/**/LICENSE*",
    "!node_modules/**/{example,examples,doc,docs}/**",
    "!node_modules/**/.eslint*",
    "!node_modules/**/.prettier*",
    "!node_modules/**/{.github,.vscode}/**",
  ],
  asarUnpack: ["**/better-sqlite3/**", "src/local/*.py"],

  icon: "icon",
  ...publish,
  mac: {
    target: ["dmg", "zip"],
    category: "public.app-category.productivity",
    ...macSigning,
    extraResources: [
      { from: "ffmpeg-bin/mac", to: "ffmpeg", filter: ["**/*"] },
      { from: "audiocap-bin/mac", to: "audiocap", filter: ["**/*"] },
    ],
    extendInfo: {
      NSMicrophoneUsageDescription:
        "Live Translator needs microphone access to capture and translate audio.",
      NSScreenCaptureUsageDescription:
        "Live Translator needs screen recording permission to capture system audio for translation.",
    },
  },
  win: {
    target: [
      { target: "nsis", arch: ["x64"] },
      { target: "portable", arch: ["x64"] },
    ],
    extraResources: [
      { from: "ffmpeg-bin/win", to: "ffmpeg", filter: ["**/*"] },
      { from: "audiocap-bin/win", to: "audiocap", filter: ["**/*"] },
    ],
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
  },
  linux: {
    target: [
      { target: "AppImage", arch: ["x64"] },
      { target: "deb", arch: ["x64"] },
    ],
    maintainer: "vvhuy298 <vvhuy298@users.noreply.github.com>",
    category: "Audio;AudioVideo",
  },
};
