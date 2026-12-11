# Docker Check — Solana Program Indexer

**Tanggal:** 2026-12-11
**Hasil: ❌ `docker compose up --build` TIDAK bisa jalan penuh di VM ini.**
Alasan utamanya satu baris: **tidak ada container yang bisa start** — `runc` gagal
membuat session keyring (`operation not permitted`), diblokir di level sandbox VM.
Docker-nya sendiri berhasil dipasang dan daemon-nya bisa hidup (dengan flag khusus).

## Yang dicoba di VM ini (Ubuntu 24.04, kernel 7.0.0-56-generic)

| Langkah | Hasil |
|---|---|
| `docker --version` awal | `docker: command not found` — belum terpasang |
| `apt-get update` (mirror default `mirror.cogentco.com`) | Macet — tidak selesai dalam 170 detik, daftar paket tetap kosong |
| `apt-get update` (hanya `azure.archive.ubuntu.com`, suite `noble`) | ✅ selesai ±6 detik |
| `apt-get install -y docker.io` | ✅ Docker **24.0.7** (`24.0.7-0ubuntu4`) |
| `apt-get install -y docker-compose-v2` | ✅ Compose **2.24.6** (`2.24.6+ds1-0ubuntu2`) |
| `systemctl start docker` (konfigurasi default) | ❌ `dockerd` exit 1 |
| `dockerd` default (manual) | ❌ `failed to start daemon: ... failed to create NAT chain DOCKER: iptables failed: iptables -t nat -N DOCKER: iptables: Failed to initialize nft: Operation not permitted` — plus modul kernel `bridge` / `br_netfilter` tidak ada di `/lib/modules/7.0.0-56-generic` |
| `dockerd --iptables=false` | ❌ `Enabling IP forwarding failed: open /proc/sys/net/ipv4/ip_forward: permission denied` dan `failed to mount overlay: invalid argument` |
| `dockerd --storage-driver=vfs --iptables=false --ip-forward=false` | ❌ `Failed to create bridge docker0 via netlink ... operation not permitted` |
| `dockerd --storage-driver=vfs --iptables=false --ip-forward=false --bridge=none` | ✅ **daemon hidup**, `docker info` OK |
| `docker pull hello-world` | ✅ berhasil (setelah 2x `TLS handshake timeout` ke `registry-1.docker.io` yang ternyata transient — dari host, registry terjangkau normal) |
| `docker run --rm hello-world` (default dan `--security-opt seccomp=unconfined`) | ❌ **exit 125**, dua-duanya: `runc create failed: unable to start container process: error during container init: unable to join session keyring: unable to create session key: operation not permitted` |
| `docker compose up --build` | ❌ `failed to solve: exit code: 1` — build berhenti di step pertama yang butuh container (`RUN apk add ...` / `RUN npm ci`), karena container tidak bisa start |

**Kesimpulan:** install ✅, daemon (degraded) ✅, pull image ✅, **jalankan container ❌**.
Blokirnya di level sandbox (keyring/namespace), bukan di konfigurasi project — tidak
bisa diakali dari dalam VM. File `Dockerfile` dan `docker-compose.yml` sendiri valid
(YAML ter-parse; `docker compose config` OK secara struktur; image frontend
`docker/dockerfile:1` ter-pull 15,19 MB). Endpoint `/health` **belum teruji via Docker**
di sini; yang sudah teruji sebelumnya hanya `npm run build` + test lokal (17/17 lolos).

> Catatan: Docker 24.0.7 + Compose 2.24.6 tetap terpasang di VM ini, tapi daemon
> sudah dihentikan lagi setelah pengecekan (tidak dibiarkan jalan).

## Menjalankan di mesin yang ada Docker (macOS / Windows / Linux)

Prasyarat: Docker Engine + Compose v2 (Docker Desktop sudah termasuk keduanya).
Tidak perlu install Node.js — semua jalan di dalam container.

```bash
# 1. Masuk ke folder repo
cd solana-indexer

# 2. (Opsional) sesuaikan konfigurasi — salin contoh lalu edit seperlunya
cp .env.example .env
# Default sudah cukup: RPC devnet, program contoh, port 3000.

# 3. Build image dan jalankan (pertama kali butuh download image ±1 menit)
docker compose up --build

# 4. Di terminal lain, cek health endpoint (tunggu sampai log menampilkan server ready)
curl http://localhost:3000/health
# Harusnya mengembalikan: {"status":"ok","programId":"...","rpcUrl":"https://api.devnet.solana.com","indexedTransactions":...}

# 5. Coba satu query (ganti signature dengan yang sudah ter-index)
curl http://localhost:3000/transactions/<signature>
# Belum ada data -> 404 {"error": "Transaction not found: ..."} itu normal.

# 6. Lihat log kapan saja
docker compose logs -f indexer

# 7. Berhenti (data SQLite di ./data tetap tersimpan)
docker compose down
# Bersihkan semuanya termasuk data: docker compose down -v
```

**Varian lain:**

```bash
# Port lain kalau 3000 sudah dipakai
PORT=3001 docker compose up --build

# Pakai Postgres, bukan SQLite (service opsional, profile "postgres")
docker compose --profile postgres up
# Lalu set DB_URL=postgres://indexer:indexer@postgres:5432/indexer (lihat README).
```

**Kalau ada masalah:**

- `port is already allocated` → ganti `PORT` seperti di atas, atau hentikan proses yang memakai port 3000.
- Build gagal di `npm ci` → cek koneksi internet, lalu `docker compose build --no-cache`.
- Data aneh / ingin mulai dari nol → `docker compose down -v && rm -rf data && docker compose up --build`.
- `docker compose` tidak dikenal → update Docker Desktop / instal plugin `docker-compose-v2`.
