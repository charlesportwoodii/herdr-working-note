// Moves a note to the Recycle Bin. It never deletes a file for good.
import { powershell, quote } from "./pictures.js";

const NO_BIN = 4;
export const RECYCLE = (path) => `$p=${quote(path.replace(/\//g, "\\"))};
if (!(Test-Path -LiteralPath $p -PathType Leaf)) { exit 0 };
if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($p)).DriveType -ne 'Fixed') { exit ${NO_BIN} };
Add-Type -AssemblyName Microsoft.VisualBasic;
[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')`;

export async function recycle(path) {
  if (!/^[A-Za-z]:/.test(path)) throw new Error("This works only for files on a Windows drive.");
  const r = await powershell(RECYCLE(path));
  if (r.code === NO_BIN) throw new Error("This drive has no Recycle Bin.");
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Windows did not move the file.");
}
