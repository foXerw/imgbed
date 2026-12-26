FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt go mod download && go mod verify
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=1 go build -trimpath -tags netgo,osusergo -ldflags="-s -w -linkmode external -extldflags '-static'" -o /imgserver ./cmd/imgserver

FROM scratch
COPY --from=build /imgserver /imgserver
USER 65532:65532
ENTRYPOINT ["/imgserver"]
CMD ["-config","/config.yaml"]
