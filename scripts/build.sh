 
set -euo pipefail
cd "$(dirname "$0")/../app"

IMAGE="${IMAGE:-k8s-strategies-demo}"
CLUSTER="${CLUSTER:-strategies}"

docker build -t "$IMAGE:v1" --build-arg VERSION=v1 --build-arg COLOR=blue .
docker build -t "$IMAGE:v2" --build-arg VERSION=v2 --build-arg COLOR=green .
docker build -t "$IMAGE:v3" --build-arg VERSION=v3 --build-arg COLOR=orange --build-arg ERROR_RATE=0.3 .

kind load docker-image "$IMAGE:v1" "$IMAGE:v2" "$IMAGE:v3" --name "$CLUSTER"
echo "Done. Images loaded into cluster '$CLUSTER': $IMAGE:v1, :v2, :v3"
