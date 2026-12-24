param([int]$Port = 8090, [switch]$Secure)
# DEMO rejim (standart): istalgan login/parol bilan kirish mumkin.
# Haqiqiy ishlatishda:  server.ps1 -Secure   (faqat roʻyxatdan oʻtgan foydalanuvchilar, parol tekshiriladi)
$Demo = -not $Secure
# Brickly — Node/Python talab qilmaydigan localhost server (Windows PowerShell 5.1)
# Login, sessiyalar va rollar boʻyicha maʼlumot boʻlimlariga ruxsat.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$root     = Split-Path -Parent $MyInvocation.MyCommand.Path
$pub      = Join-Path $root 'public'
$dataDir  = Join-Path $root 'data'
$upDir    = Join-Path $dataDir 'uploads'
$secDir   = Join-Path $dataDir 'sections'
$usersFile = Join-Path $dataDir 'users.json'
$logFile  = Join-Path $dataDir 'activity.log'
$legacyDb = Join-Path $dataDir 'db.json'
New-Item -ItemType Directory -Force $upDir, $secDir | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding($false)
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'application/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'
  '.glb' = 'model/gltf-binary'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'
  '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.gif' = 'image/gif'; '.md' = 'text/plain; charset=utf-8'
}

# ---- Rollar: qaysi boʻlimni oʻqish / yozish mumkin ----
$SECTIONS = @('meta', 'projects', 'leads', 'deals', 'payments', 'materials', 'moves', 'plans', 'integrations')
$ROLES = @{
  admin    = @{ read = $SECTIONS; write = $SECTIONS }
  menejer  = @{ read = @('meta', 'projects', 'leads', 'deals', 'payments', 'plans'); write = @('projects', 'leads', 'deals', 'payments') }
  kassir   = @{ read = @('meta', 'projects', 'deals', 'payments'); write = @('deals', 'payments') }
  omborchi = @{ read = @('meta', 'projects', 'materials', 'moves', 'plans'); write = @('materials', 'moves') }
}
$sessions = @{}
$fails = @{}
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()

function RandB64([int]$n) { $b = New-Object byte[] $n; $rng.GetBytes($b); [Convert]::ToBase64String($b) }
function NewToken { $b = New-Object byte[] 32; $rng.GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
function HashPw([string]$pw, [string]$salt) {
  $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes($pw, [Convert]::FromBase64String($salt), 60000)
  [Convert]::ToBase64String($kdf.GetBytes(32))
}
function LoadUsers {
  if (-not (Test-Path $usersFile)) { return @() }
  $t = [IO.File]::ReadAllText($usersFile, $utf8)
  if (-not $t.Trim()) { return @() }
  return @($t | ConvertFrom-Json)
}
function SaveUsers($u) { [IO.File]::WriteAllText($usersFile, (ConvertTo-Json -InputObject @($u) -Depth 5), $utf8) }
function J($o) { ConvertTo-Json -InputObject $o -Depth 6 -Compress }
function Log($s, [string]$action) {
  $who = if ($s) { "$($s.login)`t$($s.role)" } else { "-`t-" }
  [IO.File]::AppendAllText($logFile, "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`t$who`t$action`r`n", $utf8)
}
function SecFile([string]$sec) { Join-Path $secDir "$sec.json" }
function SecVer([string]$sec) { $f = SecFile $sec; if (Test-Path $f) { [string](Get-Item $f).LastWriteTimeUtc.Ticks } else { '0' } }
# Admin boʻlmagan rol obyekt tuzilmasi, narx va "sotuvda emas" holatini oʻzgartira olmaydi —
# faqat bron/sotish bilan bogʻliq maydonlar (status, mijoz, telefon, bron muddati, menejer, shartnoma).
function ProjSig($json) {
  $sb = New-Object Text.StringBuilder
  foreach ($p in @($json | ConvertFrom-Json)) {
    [void]$sb.Append("P|$($p.id)|$($p.name)|$($p.address)|$($p.deadline);")
    foreach ($b in @($p.blocks)) {
      [void]$sb.Append("B|$($b.id)|$($b.name)|$($b.floors)|$($b.perFloor)|$($b.pricePerM2);")
      foreach ($a in @($b.apartments)) { [void]$sb.Append("$($a.id)|$($a.num)|$($a.floor)|$($a.rooms)|$($a.area)|$($a.price)|$($a.status -eq 'blocked');") }
    }
  }
  $sb.ToString()
}
function PublicUser($u) { [ordered]@{ login = $u.login; name = $u.name; role = $u.role; active = [bool]$u.active } }

function Send($ctx, [int]$code, [byte[]]$bytes, [string]$type) {
  $res = $ctx.Response
  $res.StatusCode = $code
  $res.ContentType = $type
  $res.Headers.Add('Cache-Control', 'no-store')
  $res.Headers.Add('X-Content-Type-Options', 'nosniff')
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
}
function SendText($ctx, [int]$code, [string]$text, [string]$type = 'application/json; charset=utf-8') { Send $ctx $code ($utf8.GetBytes($text)) $type }
function SendErr($ctx, [int]$code, [string]$msg) { SendText $ctx $code (J @{ error = $msg }) }
function SendFile($ctx, [string]$base, [string]$rel) {
  $full = [IO.Path]::GetFullPath((Join-Path $base $rel.TrimStart('/')))
  if (-not $full.StartsWith([IO.Path]::GetFullPath($base)) -or -not (Test-Path $full -PathType Leaf)) { SendText $ctx 404 'Not found' 'text/plain; charset=utf-8'; return }
  $type = $mime[[IO.Path]::GetExtension($full).ToLower()]; if (-not $type) { $type = 'application/octet-stream' }
  Send $ctx 200 ([IO.File]::ReadAllBytes($full)) $type
}
function ReadBody($req) { $sr = New-Object IO.StreamReader($req.InputStream, $utf8); $b = $sr.ReadToEnd(); $sr.Close(); $b }
function GetSession($req) {
  $c = $req.Cookies['bsid']; if (-not $c) { return $null }
  $s = $sessions[$c.Value]
  if ($s -and $s.exp -gt (Get-Date)) { $s.exp = (Get-Date).AddHours(12); return $s }
  if ($s) { $sessions.Remove($c.Value) }
  return $null
}
function StartSession($ctx, $u) {
  $tok = NewToken
  $sessions[$tok] = [pscustomobject]@{ login = $u.login; name = $u.name; role = $u.role; exp = (Get-Date).AddHours(12) }
  $ctx.Response.Headers.Add('Set-Cookie', "bsid=$tok; Path=/; HttpOnly; SameSite=Strict")
  return $sessions[$tok]
}
function DropSessions([string]$login) { foreach ($k in @($sessions.Keys)) { if ($sessions[$k].login -eq $login) { $sessions.Remove($k) } } }
# Profil (ism, familiya, rasm) — har bir login uchun data/profiles.json da
$profFile = Join-Path $dataDir 'profiles.json'
function LoadProfiles {
  if (-not (Test-Path $profFile)) { return @() }
  $t = [IO.File]::ReadAllText($profFile, $utf8)
  if (-not $t.Trim()) { return }
  foreach ($x in ($t | ConvertFrom-Json)) { $x }   # elementlarni bittadan chiqaramiz (PS 5.1 massivni bitta obyekt qilib beradi)
}
function MeJson($s) {
  $staff = @(LoadUsers | Where-Object { $_.active } | ForEach-Object { [ordered]@{ name = $_.name; role = $_.role } })
  $p = LoadProfiles | Where-Object { $_.login -eq $s.login } | Select-Object -First 1
  $nm = if ($p -and $p.name) { $p.name } else { $s.name }
  $user = [ordered]@{ login = $s.login; name = $nm; role = $s.role; first = "$($p.first)"; last = "$($p.last)"; photo = "$($p.photo)" }
  J ([ordered]@{ user = $user; perms = $ROLES[$s.role]; staff = $staff })
}

# Konsol oynasiga bosilganda QuickEdit (belgilash) rejimi serverni qotirib qoʻymasligi uchun uni oʻchiramiz
try {
  Add-Type -Namespace Brickly -Name Con -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int h);
[DllImport("kernel32.dll")] public static extern bool GetConsoleMode(IntPtr h, out uint m);
[DllImport("kernel32.dll")] public static extern bool SetConsoleMode(IntPtr h, uint m);
'@
  $hIn = [Brickly.Con]::GetStdHandle(-10); $mode = 0
  if ([Brickly.Con]::GetConsoleMode($hIn, [ref]$mode)) { [void][Brickly.Con]::SetConsoleMode($hIn, (($mode -band (-bnot 0x0040)) -bor 0x0080)) }
} catch { }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host ""
Write-Host "  Brickly ishga tushdi:  http://localhost:$Port" -ForegroundColor Green
if ($Demo) { Write-Host "  DEMO rejim: istalgan login/parol bilan kirish mumkin (oʻchirish: -Secure)" -ForegroundColor Yellow }
elseif (-not (LoadUsers).Count) { Write-Host "  Birinchi kirish: brauzerda administrator hisobini yarating" -ForegroundColor Yellow }
Write-Host "  Toʻxtatish: Ctrl+C yoki oynani yoping" -ForegroundColor DarkGray
Write-Host ""

try {
  while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    while (-not $task.Wait(300)) { }
    $ctx = $task.Result
    try {
      $req  = $ctx.Request
      $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
      $m    = $req.HttpMethod
      if ($path.StartsWith('/api/') -or $path.StartsWith('/uploads/')) {
        $s = GetSession $req
        $users = LoadUsers

        if ($path -eq '/api/me' -and $m -eq 'GET') {
          if ($s) { SendText $ctx 200 (MeJson $s) }
          elseif ($Demo) { SendText $ctx 200 '{"user":null,"demo":true}' }
          elseif ($users.Count -eq 0) { SendText $ctx 200 '{"setup":true}' }
          else { SendText $ctx 200 '{"user":null}' }
        }
        elseif ($path -eq '/api/setup' -and $m -eq 'POST') {
          if ($users.Count -gt 0) { SendErr $ctx 403 'Administrator allaqachon yaratilgan' }
          else {
            $b = (ReadBody $req) | ConvertFrom-Json
            if ($b.login -notmatch '^[a-z0-9._-]{3,32}$' -or "$($b.password)".Length -lt 6) { SendErr $ctx 400 'Login 3–32 belgi (a-z, 0-9, . _ -), parol kamida 6 belgi' }
            else {
              $salt = RandB64 16
              $nm = if ("$($b.name)".Trim()) { "$($b.name)".Trim() } else { "$($b.login)" }
              $u = [pscustomobject]@{ login = $b.login; name = $nm; role = 'admin'; active = $true; salt = $salt; hash = (HashPw $b.password $salt) }
              SaveUsers @($u); $s = StartSession $ctx $u; Log $s 'setup: administrator yaratildi'
              SendText $ctx 200 (MeJson $s)
            }
          }
        }
        elseif ($path -eq '/api/login' -and $m -eq 'POST') {
          $b = (ReadBody $req) | ConvertFrom-Json
          $key = "$($b.login)".Trim().ToLower()
          $f = $fails[$key]
          if ($Demo) {
            # Demo: parol tekshirilmaydi. Mavjud foydalanuvchi boʻlsa — uning roli,
            # login "menejer"/"kassir"/"omborchi" boʻlsa — shu rol, aks holda administrator.
            if (-not $key) { $key = 'demo' }
            $u = $users | Where-Object { $_.login -eq $key } | Select-Object -First 1
            if (-not $u) { $role = if ($ROLES.ContainsKey($key)) { $key } else { 'admin' }; $u = [pscustomobject]@{ login = $key; name = $key; role = $role } }
            $s = StartSession $ctx $u; Log $s 'login (demo rejim)'
            SendText $ctx 200 (MeJson $s)
          }
          elseif ($f -and $f.count -ge 5 -and $f.until -gt (Get-Date)) { SendErr $ctx 429 ('Juda koʻp urinish. {0} soniyadan soʻng qayta urining' -f [int]($f.until - (Get-Date)).TotalSeconds) }
          else {
            $u = $users | Where-Object { $_.login -eq $key } | Select-Object -First 1
            if ($u -and $u.active -and (HashPw "$($b.password)" $u.salt) -eq $u.hash) {
              $fails.Remove($key); $s = StartSession $ctx $u; Log $s 'login'
              SendText $ctx 200 (MeJson $s)
            } else {
              if (-not $f -or $f.until -lt (Get-Date)) { $f = @{ count = 0; until = (Get-Date) } }
              $f.count++; if ($f.count -ge 5) { $f.until = (Get-Date).AddSeconds(60) }; $fails[$key] = $f
              Log $null "login xato: $key"
              SendErr $ctx 401 'Login yoki parol notoʻgʻri'
            }
          }
        }
        elseif (-not $s) { SendErr $ctx 401 'Avval tizimga kiring' }
        elseif ($path -eq '/api/logout' -and $m -eq 'POST') {
          $sessions.Remove($req.Cookies['bsid'].Value); Log $s 'logout'
          $ctx.Response.Headers.Add('Set-Cookie', 'bsid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0')
          SendText $ctx 200 '{"ok":true}'
        }
        elseif ($path -eq '/api/db' -and $m -eq 'GET') {
          $parts = foreach ($sec in $ROLES[$s.role].read) {
            $f = SecFile $sec
            $v = if (Test-Path $f) { [IO.File]::ReadAllText($f, $utf8) } else { 'null' }
            '"' + $sec + '":' + $v
          }
          $vers = foreach ($sec in $ROLES[$s.role].read) { '"' + $sec + '":"' + (SecVer $sec) + '"' }
          SendText $ctx 200 ('{' + (@($parts) + ('"_ver":{' + ($vers -join ',') + '}') -join ',') + '}')
        }
        elseif ($path -eq '/api/ver' -and $m -eq 'GET') {
          $vers = foreach ($sec in $ROLES[$s.role].read) { '"' + $sec + '":"' + (SecVer $sec) + '"' }
          SendText $ctx 200 ('{' + ($vers -join ',') + '}')
        }
        elseif ($path -like '/api/db/*' -and $m -eq 'POST') {
          $sec = $path.Substring(8)
          if ($SECTIONS -notcontains $sec) { SendErr $ctx 404 'Nomaʼlum boʻlim' }
          elseif ($ROLES[$s.role].write -notcontains $sec) { Log $s "RAD ETILDI: $sec ga yozish"; SendErr $ctx 403 'Bu boʻlimni oʻzgartirishga ruxsatingiz yoʻq' }
          else {
            $body = ReadBody $req; $t = $body.TrimStart()
            $f = SecFile $sec
            $base = [string]$req.Headers['X-Base-Ver']
            $cur = SecVer $sec
            if (-not ($t.StartsWith('{') -or $t.StartsWith('['))) { SendErr $ctx 400 'JSON kutilgan' }
            elseif ($base -and $base -ne $cur) {
              Log $s "TOʻQNASHUV: $sec (boshqa xodim oʻzgartirgan)"
              SendText $ctx 409 (J @{ error = 'Maʼlumotni boshqa xodim oʻzgartirdi'; ver = $cur })
            }
            elseif ($sec -eq 'projects' -and $s.role -ne 'admin' -and (Test-Path $f) -and ((ProjSig ([IO.File]::ReadAllText($f, $utf8))) -ne (ProjSig $body))) {
              Log $s 'RAD ETILDI: obyekt tuzilmasi/narxini oʻzgartirish'
              SendErr $ctx 403 'Narx va obyekt tuzilmasini faqat administrator oʻzgartiradi'
            }
            else {
              [IO.File]::WriteAllText("$f.tmp", $body, $utf8); [IO.File]::Copy("$f.tmp", $f, $true); Remove-Item "$f.tmp"
              Log $s "saqladi: $sec"
              SendText $ctx 200 ('{"ok":true,"ver":"' + (SecVer $sec) + '"}')
            }
          }
        }
        elseif ($path -eq '/api/legacy' -and $m -eq 'GET') {
          if ($s.role -ne 'admin' -or -not (Test-Path $legacyDb)) { SendText $ctx 200 'null' }
          else { Send $ctx 200 ([IO.File]::ReadAllBytes($legacyDb)) 'application/json; charset=utf-8' }
        }
        elseif ($path -eq '/api/password' -and $m -eq 'POST') {
          $b = (ReadBody $req) | ConvertFrom-Json
          $u = $users | Where-Object { $_.login -eq $s.login } | Select-Object -First 1
          if (-not $u -or (HashPw "$($b.old)" $u.salt) -ne $u.hash) { SendErr $ctx 400 'Joriy parol notoʻgʻri' }
          elseif ("$($b.new)".Length -lt 6) { SendErr $ctx 400 'Yangi parol kamida 6 belgi' }
          else { $u.salt = RandB64 16; $u.hash = HashPw $b.new $u.salt; SaveUsers $users; Log $s 'parolni oʻzgartirdi'; SendText $ctx 200 '{"ok":true}' }
        }
        elseif ($path -eq '/api/profile' -and $m -eq 'POST') {
          $b = (ReadBody $req) | ConvertFrom-Json
          $first = "$($b.first)".Trim(); $last = "$($b.last)".Trim(); $photo = "$($b.photo)"
          if (-not $first -or $first.Length -gt 40 -or $last.Length -gt 40) { SendErr $ctx 400 'Ism 1–40 belgi, familiya 40 belgigacha' }
          elseif ($photo -and ($photo.Length -gt 150000 -or $photo -notmatch '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')) { SendErr $ctx 400 'Rasm notoʻgʻri yoki juda katta' }
          else {
            $name = "$first $last".Trim()
            $list = @(LoadProfiles | Where-Object { $_.login -ne $s.login }) + @([pscustomobject]@{ login = $s.login; first = $first; last = $last; name = $name; photo = $photo })
            [IO.File]::WriteAllText($profFile, (ConvertTo-Json -InputObject @($list) -Depth 4), $utf8)
            $u = $users | Where-Object { $_.login -eq $s.login } | Select-Object -First 1
            if ($u) { $u.name = $name; SaveUsers $users }
            $s.name = $name
            Log $s 'profilni yangiladi'
            SendText $ctx 200 (MeJson $s)
          }
        }
        elseif ($path -eq '/api/users' -and $s.role -ne 'admin') { SendErr $ctx 403 'Faqat administrator' }
        elseif ($path -eq '/api/users' -and $m -eq 'GET') { SendText $ctx 200 (J @($users | ForEach-Object { PublicUser $_ })) }
        elseif ($path -eq '/api/users' -and $m -eq 'POST') {
          $b = (ReadBody $req) | ConvertFrom-Json
          $login = "$($b.login)".ToLower()
          $u = $users | Where-Object { $_.login -eq $login } | Select-Object -First 1
          $adminsLeft = @($users | Where-Object { $_.role -eq 'admin' -and $_.active -and $_.login -ne $login }).Count
          if ($login -notmatch '^[a-z0-9._-]{3,32}$') { SendErr $ctx 400 'Login 3–32 belgi: a-z, 0-9, . _ -' }
          elseif (-not $ROLES.ContainsKey("$($b.role)")) { SendErr $ctx 400 'Notoʻgʻri rol' }
          elseif (-not $u -and "$($b.password)".Length -lt 6) { SendErr $ctx 400 'Yangi foydalanuvchi uchun parol kamida 6 belgi' }
          elseif ($b.password -and "$($b.password)".Length -lt 6) { SendErr $ctx 400 'Parol kamida 6 belgi' }
          elseif ($u -and $u.role -eq 'admin' -and ($b.role -ne 'admin' -or -not $b.active) -and $adminsLeft -eq 0) { SendErr $ctx 400 'Oxirgi faol administratorni oʻzgartirib boʻlmaydi' }
          else {
            if (-not $u) { $u = [pscustomobject]@{ login = $login; name = ''; role = ''; active = $true; salt = ''; hash = '' }; $users = @($users) + $u; $act = 'yaratdi' } else { $act = 'tahrirladi' }
            $u.name = if ("$($b.name)".Trim()) { "$($b.name)".Trim() } else { $login }; $u.role = "$($b.role)"; $u.active = [bool]$b.active
            if ($b.password) { $u.salt = RandB64 16; $u.hash = HashPw "$($b.password)" $u.salt }
            SaveUsers $users; DropSessions $login
            Log $s "foydalanuvchi $act`: $login ($($u.role))"
            SendText $ctx 200 (J (PublicUser $u))
          }
        }
        elseif ($path -eq '/api/users' -and $m -eq 'DELETE') {
          $login = "$($req.QueryString['login'])".ToLower()
          if ($login -eq $s.login) { SendErr $ctx 400 'Oʻzingizni oʻchira olmaysiz' }
          else { SaveUsers @($users | Where-Object { $_.login -ne $login }); DropSessions $login; Log $s "foydalanuvchi oʻchirildi: $login"; SendText $ctx 200 '{"ok":true}' }
        }
        elseif ($path -eq '/api/log' -and $m -eq 'GET') {
          if ($s.role -ne 'admin') { SendErr $ctx 403 'Faqat administrator' }
          else {
            $lines = if (Test-Path $logFile) { @(Get-Content $logFile -Encoding UTF8 -Tail 300) } else { @() }
            [array]::Reverse($lines)
            SendText $ctx 200 (J @($lines))
          }
        }
        elseif ($path -eq '/api/plan-ai' -and $m -eq 'POST') {
          # Chizma → 3D: Claude (Messages API, toʻgʻridan-toʻgʻri HTTPS). Kalit faqat muhit oʻzgaruvchisida.
          if ($ROLES[$s.role].write -notcontains 'plans') { SendErr $ctx 403 'Ruxsat yoʻq' }
          elseif (-not $env:ANTHROPIC_API_KEY) { SendErr $ctx 503 'AI ulanmagan: serverni ANTHROPIC_API_KEY muhit oʻzgaruvchisi bilan ishga tushiring' }
          else {
            $b = ReadBody $req | ConvertFrom-Json
            $mt = [string]$b.mediaType; $data = [string]$b.data
            if (@('image/png', 'image/jpeg', 'image/webp', 'application/pdf') -notcontains $mt -or -not $data -or $data.Length -gt 4200000 -or $data -notmatch '^[A-Za-z0-9+/=]+$') { SendErr $ctx 400 'Rasm (png, jpg, webp) yoki PDF, 3 MB gacha' }
            else {
              $cfg = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'api\plan-ai.json'), $utf8) | ConvertFrom-Json
              $kind = if ($mt -eq 'application/pdf') { 'document' } else { 'image' }
              $hint = ([string]$b.hint); if ($hint.Length -gt 300) { $hint = $hint.Substring(0, 300) }
              $text = $cfg.user; if ($hint) { $text += "`nQoʻshimcha: $hint" }
              $payload = [ordered]@{
                model = $cfg.model; max_tokens = 16000; fallbacks = 'default'; system = $cfg.system
                output_config = [ordered]@{ effort = 'high'; format = [ordered]@{ type = 'json_schema'; schema = $cfg.schema } }
                messages = @(@{ role = 'user'; content = @(
                  [ordered]@{ type = $kind; source = [ordered]@{ type = 'base64'; media_type = $mt; data = $data } },
                  [ordered]@{ type = 'text'; text = $text }) })
              }
              $wr = [Net.HttpWebRequest]::Create('https://api.anthropic.com/v1/messages')
              $wr.Method = 'POST'; $wr.ContentType = 'application/json'; $wr.Timeout = 300000; $wr.ReadWriteTimeout = 300000
              $wr.Headers.Add('x-api-key', $env:ANTHROPIC_API_KEY)
              $wr.Headers.Add('anthropic-version', '2026-10-21')
              $wr.Headers.Add('anthropic-beta', 'server-side-fallback-2026-07-01')
              $bytes = $utf8.GetBytes((ConvertTo-Json -InputObject $payload -Depth 30 -Compress))
              $st = $wr.GetRequestStream(); $st.Write($bytes, 0, $bytes.Length); $st.Close()
              $code = 0; $resp = ''
              try { $rs = $wr.GetResponse(); $code = [int]$rs.StatusCode }
              catch [Net.WebException] { $rs = $_.Exception.Response; if ($rs) { $code = [int]$rs.StatusCode } }
              if ($rs) { $sr = New-Object IO.StreamReader($rs.GetResponseStream(), $utf8); $resp = $sr.ReadToEnd(); $sr.Close() }
              if ($code -eq 401) { SendErr $ctx 503 'ANTHROPIC_API_KEY notoʻgʻri' }
              elseif ($code -eq 429) { SendErr $ctx 429 'AI band — birozdan keyin qayta urinib koʻring' }
              elseif ($code -ne 200) { Write-Host "plan-ai $code $resp" -ForegroundColor Yellow; SendErr $ctx 502 "AI xatosi ($code)" }
              else {
                $r = $resp | ConvertFrom-Json
                $txt = ($r.content | Where-Object { $_.type -eq 'text' } | Select-Object -First 1).text
                if ($r.stop_reason -eq 'refusal') { SendErr $ctx 422 'AI bu faylni tahlil qilmadi' }
                elseif ($r.stop_reason -eq 'max_tokens' -or -not $txt) { SendErr $ctx 422 'Chizma juda murakkab — qismlarga boʻlib yuklang' }
                else { Log $s 'AI chizma tahlili'; SendText $ctx 200 $txt }
              }
            }
          }
        }
        elseif ($path -eq '/api/upload' -and $m -eq 'POST') {
          if ($ROLES[$s.role].write -notcontains 'plans') { SendErr $ctx 403 'Ruxsat yoʻq' }
          else {
            $ext = [IO.Path]::GetExtension([string]$req.QueryString['name']).ToLower()
            if (@('.png', '.jpg', '.jpeg', '.webp', '.gif', '.glb') -notcontains $ext) { SendErr $ctx 400 'Faqat rasm (png, jpg, webp) yoki 3D model (glb)' }
            elseif ($req.ContentLength64 -gt 15MB) { SendErr $ctx 413 'Fayl 15 MB dan katta — modelni siqing (meshopt/Draco)' }
            else {
              $file = ([Guid]::NewGuid().ToString('N').Substring(0, 12)) + $ext
              $ms = New-Object IO.MemoryStream; $req.InputStream.CopyTo($ms)
              [IO.File]::WriteAllBytes((Join-Path $upDir $file), $ms.ToArray())
              Log $s "chizma yukladi: $file"
              SendText $ctx 200 (J @{ url = "/uploads/$file" })
            }
          }
        }
        elseif ($path.StartsWith('/uploads/')) { SendFile $ctx $upDir ($path.Substring(9)) }
        else { SendErr $ctx 404 'Topilmadi' }
      }
      else {
        if ($path -eq '/' -or $path -eq '/admin') { $path = '/index.html' }
        SendFile $ctx $pub $path
      }
    }
    catch {
      Write-Host "Xato: $_" -ForegroundColor Red
      try { SendErr $ctx 500 'Server xatosi' } catch { }
    }
    finally { try { $ctx.Response.Close() } catch { } }
  }
}
finally { $listener.Stop() }
