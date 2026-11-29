FROM python:3.11-slim

WORKDIR /srv/vsi

COPY persona_system ./persona_system
COPY narrative_deck ./narrative_deck
COPY app ./app

ENV PORT=8080
ENV GOOGLE_CLOUD_PROJECT=v-si-516005
ENV GOOGLE_CLOUD_LOCATION=asia-south1
EXPOSE 8080

CMD ["python3", "app/server.py"]
