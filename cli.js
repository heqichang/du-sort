#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

function parseArgs(argv) {
  const args = {
    path: ".",
    depth: 1,
    top: Infinity,
    unit: "auto",
    includeHidden: false,
    sort: "desc",
  };

  const positional = [];
  let i = 2;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--depth") {
      args.depth = parseInt(argv[++i], 10);
    } else if (arg === "--top") {
      args.top = parseInt(argv[++i], 10);
    } else if (arg === "--unit") {
      args.unit = argv[++i];
    } else if (arg === "--include-hidden") {
      args.includeHidden = true;
    } else if (arg === "--sort") {
      args.sort = argv[++i];
    } else if (!arg.startsWith("--")) {
      positional.push(arg);
    }
    i++;
  }

  if (positional.length > 0) {
    args.path = positional[0];
  }

  return args;
}

function isHidden(name) {
  return name.startsWith(".");
}

function calcSize(entryPath, currentDepth, maxDepth, includeHidden) {
  let totalSize = 0;

  try {
    const stat = fs.statSync(entryPath);
    if (stat.isFile()) {
      return stat.size;
    }

    if (!stat.isDirectory()) {
      return 0;
    }

    if (currentDepth >= maxDepth) {
      return 0;
    }

    let entries;
    try {
      entries = fs.readdirSync(entryPath);
    } catch (e) {
      process.stderr.write(`du-sort: cannot read directory '${entryPath}': ${e.message}\n`);
      return 0;
    }

    for (const name of entries) {
      if (!includeHidden && isHidden(name)) {
        continue;
      }

      const childPath = path.join(entryPath, name);
      try {
        const childStat = fs.statSync(childPath);
        if (childStat.isFile()) {
          totalSize += childStat.size;
        } else if (childStat.isDirectory()) {
          totalSize += calcSize(childPath, currentDepth + 1, maxDepth, includeHidden);
        }
      } catch (e) {
        process.stderr.write(`du-sort: cannot access '${childPath}': ${e.message}\n`);
      }
    }
  } catch (e) {
    process.stderr.write(`du-sort: cannot access '${entryPath}': ${e.message}\n`);
  }

  return totalSize;
}

function formatSize(bytes, unit) {
  if (unit === "auto") {
    if (bytes >= 1 << 30) unit = "gb";
    else if (bytes >= 1 << 20) unit = "mb";
    else if (bytes >= 1 << 10) unit = "kb";
    else unit = "b";
  }

  switch (unit) {
    case "gb":
      return (bytes / (1 << 30)).toFixed(2) + " GB";
    case "mb":
      return (bytes / (1 << 20)).toFixed(2) + " MB";
    case "kb":
      return (bytes / (1 << 10)).toFixed(2) + " KB";
    default:
      return bytes.toFixed(2) + " B";
  }
}

function formatPercent(value) {
  return value.toFixed(1) + "%";
}

function padRight(str, len) {
  if (str.length >= len) return str;
  return str + " ".repeat(len - str.length);
}

function padLeft(str, len) {
  if (str.length >= len) return str;
  return " ".repeat(len - str.length) + str;
}

function main() {
  const args = parseArgs(process.argv);

  const rootPath = path.resolve(args.path);

  let stat;
  try {
    stat = fs.statSync(rootPath);
  } catch (e) {
    process.stderr.write(`du-sort: cannot access '${rootPath}': ${e.message}\n`);
    process.exit(1);
  }

  if (!stat.isDirectory()) {
    process.stderr.write(`du-sort: '${rootPath}' is not a directory\n`);
    process.exit(1);
  }

  let entries;
  try {
    entries = fs.readdirSync(rootPath);
  } catch (e) {
    process.stderr.write(`du-sort: cannot read directory '${rootPath}': ${e.message}\n`);
    process.exit(1);
  }

  if (!args.includeHidden) {
    entries = entries.filter((name) => !isHidden(name));
  }

  const results = [];

  for (const name of entries) {
    const entryPath = path.join(rootPath, name);
    let size;
    try {
      size = calcSize(entryPath, 0, args.depth, args.includeHidden);
    } catch (e) {
      process.stderr.write(`du-sort: cannot access '${entryPath}': ${e.message}\n`);
      continue;
    }
    results.push({ name, path: entryPath, size });
  }

  const rootTotal = results.reduce((sum, r) => sum + r.size, 0);

  if (args.sort === "desc") {
    results.sort((a, b) => b.size - a.size);
  } else {
    results.sort((a, b) => a.size - b.size);
  }

  const limited = args.top < results.length ? results.slice(0, args.top) : results;

  const sizeCol = limited.map((r) => formatSize(r.size, args.unit));
  const pctCol = limited.map((r) =>
    formatPercent(rootTotal > 0 ? (r.size / rootTotal) * 100 : 0)
  );
  const pathCol = limited.map((r) => r.name);

  const headerSize = "SIZE";
  const headerPct = "PERCENT";
  const headerPath = "PATH";

  const maxSizeLen = Math.max(headerSize.length, ...sizeCol.map((s) => s.length));
  const maxPctLen = Math.max(headerPct.length, ...pctCol.map((s) => s.length));

  const header = padLeft(headerSize, maxSizeLen) + "  " + padLeft(headerPct, maxPctLen) + "  " + headerPath;
  const separator = "-".repeat(maxSizeLen) + "  " + "-".repeat(maxPctLen) + "  " + "-".repeat(headerPath.length);

  console.log(header);
  console.log(separator);

  for (let i = 0; i < limited.length; i++) {
    const line =
      padLeft(sizeCol[i], maxSizeLen) +
      "  " +
      padLeft(pctCol[i], maxPctLen) +
      "  " +
      pathCol[i];
    console.log(line);
  }
}

main();
