// SPDX-License-Identifier: AGPL-3.0-only
import { read, walk } from "./lib.js";

const bad = walk("src", [".ts"]).concat(walk("scripts", [".ts"]), walk("tests", [".ts"])).filter(
  (f) => !read(f).split("\n").slice(0, 3).some((l) => l.includes("SPDX-License-Identifier: AGPL-3.0-only")),
);
if (bad.length) {
  console.error("CHECK-SPDX FAILED, missing header:\n" + bad.join("\n"));
  process.exit(1);
}
console.log("CHECK-SPDX ok");
