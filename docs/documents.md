# Attach a document to a task

Attach a PDF or DOCX when the task needs it. The service keeps the original and extracts the part relevant to the current work request.

- **PDF with text:** extract text from the first 64 pages, up to 24,000 characters.
- **Scanned PDF:** render up to the first four pages as bounded JPEG previews. Use an image-capable worker, or run OCR first if you need searchable text.
- **DOCX:** extract the main document's text, paragraphs, and line breaks.

On Debian or Ubuntu, install `python3 poppler-utils`. On macOS, use `brew install python poppler`. The Docker server image includes both dependencies.

The implementation is in [local-document-decoder.mjs](../src/local-document-decoder.mjs); [its tests](../test/local-documents.test.mjs) generate fixtures and exercise real parsing. Send a document as `{name, data}` in the request's `documents` array, with base64-encoded file bytes.
