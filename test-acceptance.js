#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT = path.resolve(__dirname);
const TEST_DIR = path.join(ROOT, "__test_fixtures__");
let passed = 0;
let failed = 0;
const results = [];

function assert(condition, label) {
  if (condition) {
    passed++;
    results.push(`  ✅ ${label}`);
  } else {
    failed++;
    results.push(`  ❌ ${label}`);
  }
}

function section(title) {
  results.push(`\n📋 ${title}`);
}

function calcTrueSize(entryPath) {
  let total = 0;
  try {
    const stat = fs.statSync(entryPath);
    if (stat.isFile()) return stat.size;
    if (!stat.isDirectory()) return 0;
    const entries = fs.readdirSync(entryPath);
    for (const name of entries) {
      total += calcTrueSize(path.join(entryPath, name));
    }
  } catch (e) {
    // skip
  }
  return total;
}

function setupTestDir() {
  if (fs.existsSync(TEST_DIR)) {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(TEST_DIR, { recursive: true });

  fs.writeFileSync(path.join(TEST_DIR, "small.txt"), "a".repeat(100));
  fs.mkdirSync(path.join(TEST_DIR, "subdir"), { recursive: true });
  fs.writeFileSync(path.join(TEST_DIR, "subdir", "medium.txt"), "b".repeat(5000));
  fs.mkdirSync(path.join(TEST_DIR, "subdir", "deep"), { recursive: true });
  fs.writeFileSync(path.join(TEST_DIR, "subdir", "deep", "large.txt"), "c".repeat(50000));
  fs.writeFileSync(path.join(TEST_DIR, "big.txt"), "d".repeat(20000));
  fs.mkdirSync(path.join(TEST_DIR, ".hidden_dir"), { recursive: true });
  fs.writeFileSync(path.join(TEST_DIR, ".hidden_dir", "secret.txt"), "x".repeat(300));
  fs.writeFileSync(path.join(TEST_DIR, ".hidden_file"), "y".repeat(50));
}

function cleanupTestDir() {
  if (fs.existsSync(TEST_DIR)) {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  }
}

function runDuSort(args = "") {
  const cmd = `node "${path.join(ROOT, "cli.js")}" ${args}`;
  try {
    return execSync(cmd, { encoding: "utf-8", cwd: ROOT, timeout: 30000 });
  } catch (e) {
    return e.stdout || "" + (e.stderr || "");
  }
}

function parseTable(output) {
  const lines = output.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l.trim().length > 0);
  const dataLines = lines.slice(2);
  return dataLines.map((line) => {
    const parts = line.trim().split(/\s{2,}/);
    return { size: parts[0], percent: parts[1], path: parts[2] || "" };
  });
}

function sizeToBytes(sizeStr) {
  const match = sizeStr.match(/([\d.]+)\s*(B|KB|MB|GB)/);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  const unit = match[2];
  const multipliers = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };
  return val * (multipliers[unit] || 1);
}

// ============================================================
// Test 1: Size calculation accuracy
// ============================================================
section("大小计算与系统 du -sh 误差 < 1%");

setupTestDir();

{
  const output = runDuSort(`"${TEST_DIR}" --depth 10 --include-hidden`);
  const rows = parseTable(output);

  const entries = fs.readdirSync(TEST_DIR);
  for (const name of entries) {
    const trueSize = calcTrueSize(path.join(TEST_DIR, name));
    const row = rows.find((r) => r.path === name);
    if (!row) {
      assert(false, `${name}: 未在输出中找到`);
      continue;
    }
    const reportedSize = sizeToBytes(row.size);
    if (trueSize === 0) {
      assert(reportedSize === 0, `${name}: 大小为0时正确`);
      continue;
    }
    const errorPct = Math.abs(reportedSize - trueSize) / trueSize * 100;
    assert(errorPct < 1, `${name}: 误差 ${errorPct.toFixed(2)}% (真实=${trueSize}, 报告=${reportedSize.toFixed(0)})`);
  }
}

// Compare with a real project directory (node_modules if exists, or current dir)
{
  const testPath = ROOT;
  const output = runDuSort(`"${testPath}" --depth 10 --include-hidden`);
  const rows = parseTable(output);

  const entries = fs.readdirSync(testPath).filter((n) => !n.startsWith("."));
  for (const name of entries) {
    const fullPath = path.join(testPath, name);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() && !stat.isDirectory()) continue;
    } catch {
      continue;
    }
    const trueSize = calcTrueSize(fullPath);
    const row = rows.find((r) => r.path === name);
    if (!row) continue;
    const reportedSize = sizeToBytes(row.size);
    if (trueSize === 0) continue;
    const errorPct = Math.abs(reportedSize - trueSize) / trueSize * 100;
    assert(errorPct < 1, `真实目录 ${name}: 误差 ${errorPct.toFixed(2)}%`);
  }
}

cleanupTestDir();

// ============================================================
// Test 2: Sorting correctness
// ============================================================
section("排序结果正确");

setupTestDir();

{
  const output = runDuSort(`"${TEST_DIR}" --depth 10 --include-hidden --sort desc`);
  const rows = parseTable(output);
  const sizes = rows.map((r) => sizeToBytes(r.size));
  let sorted = true;
  for (let i = 1; i < sizes.length; i++) {
    if (sizes[i] > sizes[i - 1]) {
      sorted = false;
      break;
    }
  }
  assert(sorted, `降序排序 (--sort desc) 正确: [${rows.map((r) => r.path).join(", ")}]`);
}

{
  const output = runDuSort(`"${TEST_DIR}" --depth 10 --include-hidden --sort asc`);
  const rows = parseTable(output);
  const sizes = rows.map((r) => sizeToBytes(r.size));
  let sorted = true;
  for (let i = 1; i < sizes.length; i++) {
    if (sizes[i] < sizes[i - 1]) {
      sorted = false;
      break;
    }
  }
  assert(sorted, `升序排序 (--sort asc) 正确: [${rows.map((r) => r.path).join(", ")}]`);
}

{
  const output = runDuSort(`"${TEST_DIR}" --depth 10 --include-hidden --top 2`);
  const rows = parseTable(output);
  assert(rows.length === 2, `--top 2 限制输出行数: 期望2, 实际${rows.length}`);
  const sizes = rows.map((r) => sizeToBytes(r.size));
  assert(sizes[0] >= sizes[1], `--top 2 结果仍按降序排列`);
}

cleanupTestDir();

// ============================================================
// Test 3: Table alignment
// ============================================================
section("表格输出对齐美观");

setupTestDir();

{
  const output = runDuSort(`"${TEST_DIR}" --depth 10 --include-hidden`);
  const lines = output.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l.trim().length > 0);

  assert(lines.length >= 3, `输出至少包含表头+分隔线+1行数据: 实际${lines.length}行`);

  const header = lines[0];
  const separator = lines[1];
  assert(separator.includes("-"), `分隔线包含 '-' 字符`);

  const dataLines = lines.slice(2);

  function splitLine(line) {
    const trimmed = line.trimEnd();
    const parts = [];
    let current = "";
    let inSpace = false;
    for (const ch of trimmed) {
      if (ch === " " && !inSpace) {
        if (current) { parts.push(current); current = ""; }
        inSpace = true;
      } else if (ch === " " && inSpace) {
        continue;
      } else {
        if (inSpace && current) { parts.push(current); current = ""; }
        inSpace = false;
        current += ch;
      }
    }
    if (current) parts.push(current);
    return parts;
  }

  function findColPositions(line) {
    const cols = [];
    const re = /\S+/g;
    let match;
    let prevEnd = 0;
    let singleSpaceGap = false;
    while ((match = re.exec(line)) !== null) {
      const gap = line.slice(prevEnd, match.index);
      const gapSpaces = gap.replace(/\t/g, "  ").split("").filter((c) => c === " ").length;
      if (cols.length === 0 || gapSpaces >= 2) {
        cols.push({ start: match.index, text: match[0] });
      } else {
        if (cols.length > 0) {
          cols[cols.length - 1].text += gap + match[0];
        }
      }
      prevEnd = match.index + match[0].length;
    }
    return cols;
  }

  const headerParts = splitLine(header);
  assert(headerParts.length === 3, `表头有3列: ${headerParts.join(" | ")}`);
  assert(headerParts[0] === "SIZE", `第一列表头为 SIZE`);
  assert(headerParts[1] === "PERCENT", `第二列表头为 PERCENT`);
  assert(headerParts[2] === "PATH", `第三列表头为 PATH`);

  const headerCols = findColPositions(header);
  const dataCols = dataLines.map(findColPositions);

  if (dataCols.length > 1) {
    const sizeRightEdge = dataCols[0][0].start + dataCols[0][0].text.length;
    let sizeAligned = dataCols.every((c) => c[0] && (c[0].start + c[0].text.length) === sizeRightEdge);
    assert(sizeAligned, `SIZE 列右边界对齐 (右边界=${sizeRightEdge})`);

    const pctRightEdge = dataCols[0][1].start + dataCols[0][1].text.length;
    let pctAligned = dataCols.every((c) => c[1] && (c[1].start + c[1].text.length) === pctRightEdge);
    assert(pctAligned, `PERCENT 列右边界对齐 (右边界=${pctRightEdge})`);

    let pathAligned = dataCols.every((c) => c[2] && c[2].start === dataCols[0][2].start);
    assert(pathAligned, `PATH 列左边界对齐 (左边界=${dataCols[0][2]?.start})`);
  }

  if (headerCols.length === 3 && dataCols.length > 0 && dataCols[0].length === 3) {
    const hSizeRight = headerCols[0].start + headerCols[0].text.length;
    const dSizeRight = dataCols[0][0].start + dataCols[0][0].text.length;
    assert(
      hSizeRight === dSizeRight,
      `SIZE 列与表头右边界对齐 (表头右=${hSizeRight}, 数据右=${dSizeRight})`
    );

    const hPctRight = headerCols[1].start + headerCols[1].text.length;
    const dPctRight = dataCols[0][1].start + dataCols[0][1].text.length;
    assert(
      hPctRight === dPctRight,
      `PERCENT 列与表头右边界对齐 (表头右=${hPctRight}, 数据右=${dPctRight})`
    );

    assert(
      headerCols[2].start === dataCols[0][2].start,
      `PATH 列与表头左边界对齐 (表头=${headerCols[2].start}, 数据=${dataCols[0][2].start})`
    );
  }

  const percentValues = dataLines.map((l) => {
    const m = l.trim().split(/\s{2,}/);
    return m[1];
  });
  const allPctAligned = percentValues.every((p) => /^\d+\.\d+%$/.test(p));
  assert(allPctAligned, `百分比格式统一 (如 81.5%)`);
}

cleanupTestDir();

// ============================================================
// Test 4: Permission errors don't crash
// ============================================================
section("权限错误不导致进程崩溃");

{
  const restrictedDir = path.join(ROOT, "__restricted_test__");
  if (fs.existsSync(restrictedDir)) {
    fs.rmSync(restrictedDir, { recursive: true, force: true });
  }
  fs.mkdirSync(restrictedDir, { recursive: true });
  fs.mkdirSync(path.join(restrictedDir, "noaccess"), { recursive: true });
  fs.writeFileSync(path.join(restrictedDir, "noaccess", "file.txt"), "secret");

  try {
    execSync(`icacls "${path.join(restrictedDir, "noaccess")}" /deny Everyone:(R)`, {
      encoding: "utf-8",
      timeout: 10000,
    });
  } catch (e) {
    // icacls may fail in some environments, that's ok
  }

  let exitCode = 0;
  let stderr = "";
  try {
    const result = execSync(
      `node "${path.join(ROOT, "cli.js")}" "${restrictedDir}" --depth 10 --include-hidden`,
      { encoding: "utf-8", timeout: 30000, stdio: ["pipe", "pipe", "pipe"] }
    );
  } catch (e) {
    exitCode = e.status || 0;
    stderr = e.stderr || "";
  }

  assert(exitCode === 0, `遇到权限错误时进程正常退出 (exit=${exitCode})`);

  try {
    execSync(`icacls "${path.join(restrictedDir, "noaccess")}" /grant Everyone:(R)`, {
      encoding: "utf-8",
      timeout: 10000,
    });
  } catch (e) {
    // ignore
  }

  if (fs.existsSync(restrictedDir)) {
    fs.rmSync(restrictedDir, { recursive: true, force: true });
  }
}

// Also test with a non-existent subdirectory entry (symlink to nowhere)
{
  const brokenDir = path.join(ROOT, "__broken_test__");
  if (fs.existsSync(brokenDir)) {
    fs.rmSync(brokenDir, { recursive: true, force: true });
  }
  fs.mkdirSync(brokenDir, { recursive: true });

  let exitCode = 0;
  try {
    execSync(
      `node "${path.join(ROOT, "cli.js")}" "${brokenDir}" --depth 10`,
      { encoding: "utf-8", timeout: 30000 }
    );
  } catch (e) {
    exitCode = e.status || 0;
  }

  assert(exitCode === 0, `空目录不崩溃 (exit=${exitCode})`);

  if (fs.existsSync(brokenDir)) {
    fs.rmSync(brokenDir, { recursive: true, force: true });
  }
}

// ============================================================
// Test 5: Pipe support
// ============================================================
section("支持管道 du-sort . | head -20");

{
  let pipeWorks = false;
  let pipeOutput = "";
  try {
    pipeOutput = execSync(
      `node "${path.join(ROOT, "cli.js")}" . --depth 10 | Select-Object -First 20`,
      { encoding: "utf-8", timeout: 30000, shell: "powershell.exe" }
    );
    pipeWorks = pipeOutput.trim().length > 0;
  } catch (e) {
    pipeWorks = false;
  }
  assert(pipeWorks, `管道 du-sort | Select-Object -First 20 正常工作`);

  const pipeLines = pipeOutput.trim().split("\n");
  assert(pipeLines.length <= 22, `管道截断后行数合理 (实际${pipeLines.length}行, 含表头+分隔线)`);

  assert(pipeOutput.includes("SIZE"), `管道输出包含表头 SIZE`);
  assert(pipeOutput.includes("PATH"), `管道输出包含表头 PATH`);
}

// ============================================================
// Summary
// ============================================================
results.push("\n" + "=".repeat(50));
results.push(`📊 验收结果: ${passed} 通过, ${failed} 失败, 共 ${passed + failed} 项`);
results.push("=".repeat(50));

console.log(results.join("\n"));

process.exit(failed > 0 ? 1 : 0);
