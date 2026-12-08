const { FusesPlugin } = require("@electron-forge/plugin-fuses");
const { FuseV1Options, FuseVersion } = require("@electron/fuses");
const path = require("node:path");
const fs = require("node:fs");

module.exports = {
    packagerConfig: {
        asar: true,
        // Exclude test runtime, dev tools, and unneeded assets from app.asar
        // (test-runtime is packaged externally via extraResource)
        ignore: [
            /^\/test-runtime($|\/)/,
            /^\/bin($|\/)/,
            /^\/\.git($|\/)/,
            /^\/\.github($|\/)/,
            /^\/\.vscode($|\/)/,
            /^\/image.*\.png$/,
            /\.md$/,
        ],
        extraResource: [
            path.resolve(__dirname, "test-runtime"),
            path.resolve(__dirname, "bin/node.exe"),
        ],
        afterCopyExtraResources: [
            (buildPath, electronVersion, platform, arch, done) => {
                // Ensure transient test artifacts/workspaces are not bundled in release
                const targetWorkspace = path.join(
                    buildPath,
                    "resources",
                    "test-runtime",
                    "workspace",
                );

                if (fs.existsSync(targetWorkspace)) {
                    fs.rmSync(targetWorkspace, {
                        recursive: true,
                        force: true,
                    });
                }
                done();
            },
        ],
    },
    rebuildConfig: {},
    makers: [
        {
            name: "@electron-forge/maker-squirrel",
            config: {},
        },
        {
            name: "@electron-forge/maker-zip",
            platforms: ["darwin"],
        },
        {
            name: "@electron-forge/maker-deb",
            config: {},
        },
        {
            name: "@electron-forge/maker-rpm",
            config: {},
        },
    ],
    publishers: [
        {
            name: "@electron-forge/publisher-github",
            config: {
                repository: {
                    owner: "kiwiKaptain",
                    name: "electron-test-runner",
                },
                prerelease: true,
            },
        },
    ],
    plugins: [
        {
            name: "@electron-forge/plugin-auto-unpack-natives",
            config: {},
        },
        // Electron Fuses configure hardened runtime security flags at package time
        new FusesPlugin({
            version: FuseVersion.V1,
            [FuseV1Options.RunAsNode]: false,
            [FuseV1Options.EnableCookieEncryption]: true,
            [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
            [FuseV1Options.EnableNodeCliInspectArguments]: false,
            [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
            [FuseV1Options.OnlyLoadAppFromAsar]: true,
        }),
    ],
};
