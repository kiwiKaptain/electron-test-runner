// playwright-runner.js
const cli = process.argv[2];
process.argv.splice(2, 1); // so Playwright sees: node runner test ...

process.on("message", (msg) => {
    if (msg === "graceful-stop") {
        // Triggers Playwright's own SIGINT handler -> reporters run onEnd -> reports written
        process.emit("SIGINT");
    }
});

require(cli);