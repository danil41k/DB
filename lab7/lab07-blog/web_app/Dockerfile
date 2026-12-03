# Вебзастосунок блогу: Python 3.12 + Flask + pymongo (образ є для amd64 і arm64)
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 MPLCONFIGDIR=/tmp/matplotlib
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 5000
STOPSIGNAL SIGINT
CMD ["python", "app.py"]
