# Deploying the service

One image serves every setup (decision D5). The default build runs the **mock** backend: deterministic synthetic predictions pushed through the real scoring code, no GPU, no model download. The **tribe** build adds TRIBE v2 and torch and needs an NVIDIA GPU.

| Setup | Backend | Hardware | Command |
|---|---|---|---|
| Local demo | mock | any machine with Docker | `docker compose up` |
| Local real model | tribe | NVIDIA GPU, 24 GB+ VRAM | `docker compose --profile gpu up gpu` |
| Any container host | either | CPU (mock) or GPU (tribe) | `docker build service` |
| Hugging Face Docker Space | mock on free CPU; tribe only on paid GPU | see below | push `service/` to a Space |

TRIBE v2 is licensed CC BY-NC 4.0, so any deployment that runs the real model must be non-commercial. No image built from this repository contains model weights; they download at runtime with your own `HF_TOKEN`.

## 1. Local, mock backend

```bash
docker compose up --build
curl localhost:8000/readyz        # {"status":"ready"}
```

The port is bound to `127.0.0.1` only. Without `API_KEY` the mock accepts unauthenticated requests, which is fine on localhost; copy `.env.example` to `.env` and set `API_KEY` (and `ALLOWED_ORIGINS=chrome-extension://<id>`) to require it. Every setting in `.env` reaches the mock service; only `BACKEND` is fixed to `mock`. The atlas ships inside the package, so the container starts offline.

## 2. Local, real model

Requirements: an NVIDIA GPU with 24 GB or more of memory (a 15 GB T4 runs out of memory, [tribev2#28](https://github.com/facebookresearch/tribev2/issues/28); third-party reports put the full stack at 24-40 GB), the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html), and a Hugging Face token from an account that accepted the [Llama 3.2 license](https://huggingface.co/meta-llama/Llama-3.2-3B).

```bash
cp .env.example .env              # set API_KEY and HF_TOKEN
docker compose --profile gpu up --build gpu
```

The first clip downloads TRIBE v2, V-JEPA 2, Wav2Vec-BERT and Llama 3.2 3B into the `model-cache` volume (tens of GB) and takes several minutes; later clips reuse them. The service refuses to start without `API_KEY` and `HF_TOKEN`. The image has no `uv`, so keep `TRIBE_TRANSCRIBE=false`: with `true` the service refuses to start rather than fail on the first clip.

## 3. Any container host

```bash
docker build -t neuralfeed-service service                               # mock
docker build -t neuralfeed-service:tribe --build-arg WITH_TRIBE=true service  # real model
docker run -p 8000:8000 -e API_KEY=... -e ALLOWED_ORIGINS=chrome-extension://<id> neuralfeed-service
```

The container runs as uid 1000, listens on `UVICORN_PORT` (default 8000), logs JSON to stdout and reports health on `/healthz` (Docker `HEALTHCHECK` included). Use `/readyz` for load-balancer readiness. Mount a volume at `/home/app/.cache` for the tribe build so model downloads survive restarts. Put TLS in front (the host's proxy, Caddy or a managed load balancer); the service speaks plain HTTP. Rate limits are per client IP as seen by the service. Behind a proxy, set `FORWARDED_ALLOW_IPS` to the proxy's address (uvicorn then trusts its `X-Forwarded-For`); otherwise every user shares the proxy's limit. Never set it to `*` when the port is reachable directly.

## 4. Hugging Face Docker Space

ZeroGPU works only with the Gradio SDK and TRIBE has failed on it ([tribev2#24](https://github.com/facebookresearch/tribev2/issues/24)), so this project uses a **Docker** Space.

1. Create a Space with SDK *Docker* and push the contents of `service/` to it.
2. Prepend this front matter to the Space's `README.md`:

   ```yaml
   ---
   title: NeuralFeed
   sdk: docker
   app_port: 8000
   ---
   ```
3. In *Settings → Variables and secrets*, add `API_KEY` as a secret and `ALLOWED_ORIGINS` as a variable.
4. **Demo:** leave the default build on the free *CPU basic* hardware (2 vCPU, 16 GB). It runs the mock backend.
5. **Real model:** only on paid GPU hardware with 24 GB or more (for example 1x L4 or A10G), with the Dockerfile build argument `WITH_TRIBE=true` (edit the `ARG` default in the Space copy), `BACKEND=tribe` and `HF_TOKEN` as a secret. Set the Space to sleep when idle so it does not bill around the clock.

## Costs

Prices from [huggingface.co/pricing](https://huggingface.co/pricing) on 2026-12-19; other GPU clouds are in the same range. Treat throughput as a guess until measured: there are no official TRIBE v2 inference timings.

| Option | Price | What to expect |
|---|---|---|
| Mock, local or Space CPU basic | free | instant results that mean nothing about the clip |
| 1x Nvidia L4, 24 GB | $0.80/h | probably the smallest card that fits; expect tens of seconds per 30 s clip, unmeasured |
| Nvidia A10G large, 24 GB | $1.50/h | similar memory, more CPU and RAM |
| Nvidia A100 large, 80 GB | $2.50/h | comfortable memory headroom |

Rough budget: if one 30 s clip takes 20-60 s of GPU time, an L4 at $0.80/h costs about $0.005-0.015 per clip while busy. Idle time dominates for a personal deployment: an L4 left running all month is about $580. Sleep-on-idle (Spaces) or stopping the container when not in use matters far more than per-clip cost. Measure your own numbers with the timings in the JSON logs (`duration_ms`).

## Security checklist

- [ ] `API_KEY` set to a random 32-byte value (`openssl rand -hex 32`); the real backend refuses to start without one.
- [ ] `ALLOWED_ORIGINS` lists only your extension's `chrome-extension://` origin. CORS is not authentication; the key is.
- [ ] Served over HTTPS only; the port is not exposed directly to the internet without TLS.
- [ ] `DEBUG` is false, so `/docs` and `/openapi.json` are off.
- [ ] `RATE_LIMIT` and `QUEUE_SIZE` fit your GPU; behind a proxy, `FORWARDED_ALLOW_IPS` names only that proxy.
- [ ] `HF_TOKEN` is a read-only token, stored as a secret, never in the image or the repository.
- [ ] The host keeps nothing: clips live in a per-request temp directory removed after each request; results are cached in memory only; logs carry no clip content or URLs.
- [ ] The deployment is non-commercial (TRIBE v2 is CC BY-NC 4.0) and states it uses Llama 3.2 ("Built with Llama").
- [ ] Images are rebuilt when Dependabot updates `service/uv.lock` or the base images.
