# The API as a static binary. Built by the root compose.yaml; the lesson library is embedded.
FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -o /api .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /api /api
ENV SERVER_HOST=0.0.0.0 SERVER_PORT=8080
EXPOSE 8080
ENTRYPOINT ["/api"]
