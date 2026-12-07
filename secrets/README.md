# Local File-Backed Docker Compose Secrets

This directory contains local, development-only file-backed secrets mounted into the CostPiolet API container via Docker Compose.

> [!CAUTION]
> **NEVER commit `*.txt` secret files into Git or include them in Docker images.**
> All files in `secrets/` except `*.example` and `README.md` are ignored by `.gitignore` and `.dockerignore`.

## Setup Instructions

1. Copy each example file to a `.txt` file:
   ```bash
   cp secrets/jwt_secret.txt.example secrets/jwt_secret.txt
   cp secrets/encryption_key.txt.example secrets/encryption_key.txt
   cp secrets/key_hash_pepper.txt.example secrets/key_hash_pepper.txt
   ```
2. Populate them with your development secrets (**never reuse example placeholders in production**):
   - `jwt_secret.txt`: minimum 32 non-whitespace characters
   - `encryption_key.txt`: **exact** 32 UTF-8 bytes or 64 valid hexadecimal characters
   - `key_hash_pepper.txt`: minimum 16 non-whitespace characters
3. Start the services with secrets:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.secrets.yml up -d
   ```
