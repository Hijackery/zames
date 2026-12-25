FROM python:3.13-slim
WORKDIR /app
COPY app.py index.html ./
COPY fonts ./fonts
USER nobody
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=150s --retries=3 \
  CMD python -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8080/healthz',timeout=4).status==200 else 1)"
CMD ["python", "-u", "app.py"]
