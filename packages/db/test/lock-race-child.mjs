// One contender in the lock race (lock.test.ts): waits for the shared start time, tries once, reports, and
// holds what it got until the test says every contender has tried (it closes this process's input).
const [, , lockModule, lockPath, startAt] = process.argv;
const { acquireLock } = await import(lockModule);
while (Date.now() < Number(startAt)) {
  // Spin to the shared start so the attempts overlap.
}
let release = null;
try {
  release = acquireLock(lockPath);
  process.stdout.write("won");
} catch (err) {
  process.stdout.write(err.message.startsWith("Another Spector server is using the local database") ? "refused" : `error ${err.message}`);
}
process.stdin.resume();
process.stdin.on("end", () => {
  release?.();
  process.exit(0);
});
