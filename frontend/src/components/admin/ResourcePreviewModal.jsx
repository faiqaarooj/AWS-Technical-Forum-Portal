import React, { useState, useEffect, useMemo } from 'react';
import { curriculumAPI, sessionResourcesAPI, tasksAPI } from '../../services/api';
import Button from '../common/Button';
import {
  X,
  Download,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  FileText,
  Table as TableIcon,
  Code2,
  AlertCircle,
} from 'lucide-react';

const formatBytes = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

const parseCsvRows = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (rows.length >= 250) break;
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
};

export const ResourcePreviewModal = ({ resource, onClose, onDownload }) => {
  const [zoom, setZoom] = useState(100);
  const [textContent, setTextContent] = useState('');
  const [loadingText, setLoadingText] = useState(false);
  const [textError, setTextError] = useState('');
  const [csvAsTable, setCsvAsTable] = useState(true);
  const [blobUrl, setBlobUrl] = useState(null);
  const [loadingBlob, setLoadingBlob] = useState(false);
  const [blobError, setBlobError] = useState(null);

  if (!resource) return null;

  const isLink = !resource.hasFile && Boolean(resource.externalUrl);
  const fileName = resource.fileName || resource.title || 'document';
  const ext = (fileName.includes('.') ? fileName.split('.').pop() : '').toLowerCase();

  const isPdf = !isLink && ext === 'pdf';
  const isImage = !isLink && ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
  const isCsv = !isLink && ext === 'csv';
  const isJson = !isLink && ext === 'json';
  const isTextLike = !isLink && ['txt', 'md', 'csv', 'json', 'yaml', 'yml'].includes(ext);

  useEffect(() => {
    let active = true;
    if (isLink || isTextLike || (!isPdf && !isImage)) {
      setBlobUrl(null);
      return () => {};
    }

    setLoadingBlob(true);
    setBlobError(null);

    const loadBlob = async () => {
      try {
        const res =
          resource.source === 'task'
            ? await tasksAPI.fetchDocumentBlob(resource.taskId, false)
            : resource.source === 'session'
            ? await sessionResourcesAPI.fetchFileBlob(resource.sessionId, resource.id, false)
            : await curriculumAPI.fetchResourceBlob(resource.id, false);
        if (!active) return;
        const objUrl = URL.createObjectURL(res.data);
        setBlobUrl(objUrl);
      } catch (err) {
        if (!active) return;
        setBlobError(err.response?.data?.detail || 'Unable to load preview.');
      } finally {
        if (active) setLoadingBlob(false);
      }
    };

    loadBlob();

    return () => {
      active = false;
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [resource, isLink, isTextLike, isPdf, isImage]);

  useEffect(() => {
    let active = true;
    setTextContent('');
    setTextError('');
    setZoom(100);

    if (!isTextLike) return () => {};

    const loadText = async () => {
      try {
        setLoadingText(true);
        const res =
          resource.source === 'task'
            ? await tasksAPI.fetchDocumentText(resource.taskId)
            : resource.source === 'session'
            ? await sessionResourcesAPI.fetchTextContent(resource.sessionId, resource.id)
            : await curriculumAPI.fetchResourceTextContent(resource.id);
        if (!active) return;
        const raw = typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2);
        if (isJson) {
          try {
            setTextContent(JSON.stringify(JSON.parse(raw), null, 2));
          } catch {
            setTextContent(raw);
          }
        } else {
          setTextContent(raw);
        }
      } catch (err) {
        if (active) {
          setTextError(err.response?.data?.detail || 'Unable to load text preview.');
        }
      } finally {
        if (active) setLoadingText(false);
      }
    };

    loadText();
    return () => {
      active = false;
    };
  }, [resource, isTextLike, isJson]);

  const csvRows = useMemo(() => {
    if (!isCsv || !textContent) return [];
    return parseCsvRows(textContent);
  }, [isCsv, textContent]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-5">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl border border-[#E5EBE7] bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E5EBE7] bg-[#F7FAF8]">
          <div className="min-w-0">
            <h3 className="font-['Manrope'] text-sm font-extrabold text-[#172B24] truncate">
              {resource.title}
            </h3>
            <p className="text-[11px] text-[#64756B] truncate">
              {isLink
                ? resource.externalUrl
                : `${fileName}${resource.fileSizeBytes ? ` · ${formatBytes(resource.fileSizeBytes)}` : ''}`}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isImage && (
              <div className="hidden sm:flex items-center gap-1 rounded-lg border border-[#E5EBE7] bg-white px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(50, z - 25))}
                  className="p-1 rounded hover:bg-[#F7FAF8] text-[#52635A]"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-bold text-[#172B24] w-10 text-center">{zoom}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(200, z + 25))}
                  className="p-1 rounded hover:bg-[#F7FAF8] text-[#52635A]"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {isCsv && textContent && (
              <div className="inline-flex rounded-lg border border-[#E5EBE7] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setCsvAsTable(true)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ${
                    csvAsTable ? 'bg-[#E2F2E8] text-[#276B45]' : 'text-[#64756B]'
                  }`}
                >
                  <TableIcon className="w-3 h-3" /> Table
                </button>
                <button
                  type="button"
                  onClick={() => setCsvAsTable(false)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ${
                    !csvAsTable ? 'bg-[#E2F2E8] text-[#276B45]' : 'text-[#64756B]'
                  }`}
                >
                  <Code2 className="w-3 h-3" /> Raw
                </button>
              </div>
            )}

            {isLink ? (
              <a
                href={resource.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F8052] hover:bg-[#276B45] px-3 py-1.5 text-xs font-bold text-white transition-colors"
              >
                Open Link <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <Button variant="primary" size="sm" icon={Download} onClick={() => onDownload(resource)}>
                Download
              </Button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#64756B] hover:text-[#172B24]"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-[#F7FAF8] p-4 min-h-[420px]">
          {isLink ? (
            <div className="mx-auto max-w-lg rounded-xl border border-[#E5EBE7] bg-white p-8 text-center my-8">
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
                <ExternalLink className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-extrabold text-[#172B24]">{resource.title}</h4>
              {resource.description && (
                <p className="mt-1.5 text-xs text-[#64756B] leading-5">{resource.description}</p>
              )}
              <p className="mt-3 rounded-lg bg-[#F7FAF8] border border-[#E5EBE7] px-3 py-2 text-[11px] font-mono text-[#52635A] break-all">
                {resource.externalUrl}
              </p>
              <div className="mt-5">
                <a
                  href={resource.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F8052] hover:bg-[#276B45] px-4 py-2 text-xs font-bold text-white"
                >
                  Open External Resource <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ) : isPdf ? (
            loadingBlob ? (
              <div className="py-16 text-center text-xs font-semibold text-[#64756B]">
                Loading PDF preview...
              </div>
            ) : blobError ? (
              <div className="mx-auto max-w-md rounded-xl border border-rose-200 bg-rose-50 p-6 text-center my-8">
                <AlertCircle className="w-6 h-6 text-rose-600 mx-auto mb-2" />
                <p className="text-xs font-semibold text-rose-700">{blobError}</p>
              </div>
            ) : (
              <iframe
                title={resource.title}
                src={blobUrl}
                className="w-full h-[70vh] rounded-xl border border-[#E5EBE7] bg-white"
              />
            )
          ) : isImage ? (
            loadingBlob ? (
              <div className="py-16 text-center text-xs font-semibold text-[#64756B]">
                Loading image preview...
              </div>
            ) : blobError ? (
              <div className="mx-auto max-w-md rounded-xl border border-rose-200 bg-rose-50 p-6 text-center my-8">
                <AlertCircle className="w-6 h-6 text-rose-600 mx-auto mb-2" />
                <p className="text-xs font-semibold text-rose-700">{blobError}</p>
              </div>
            ) : (
              <div className="flex items-center justify-center min-h-[60vh] overflow-auto">
                <img
                  src={blobUrl}
                  alt={resource.title}
                  style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? '100%' : 'none' }}
                  className="rounded-xl border border-[#E5EBE7] bg-white shadow-sm object-contain transition-all"
                />
              </div>
            )
          ) : isTextLike ? (
            loadingText ? (
              <div className="py-16 text-center text-xs font-semibold text-[#64756B]">
                Loading safe text preview...
              </div>
            ) : textError ? (
              <div className="mx-auto max-w-md rounded-xl border border-rose-200 bg-rose-50 p-6 text-center my-8">
                <AlertCircle className="w-6 h-6 text-rose-600 mx-auto mb-2" />
                <p className="text-xs font-semibold text-rose-700">{textError}</p>
              </div>
            ) : isCsv && csvAsTable && csvRows.length > 0 ? (
              <div className="overflow-auto rounded-xl border border-[#E5EBE7] bg-white max-h-[68vh]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#F7FAF8] sticky top-0 border-b border-[#E5EBE7]">
                    <tr>
                      {csvRows[0].map((cell, ci) => (
                        <th key={ci} className="px-3 py-2 font-extrabold text-[#172B24] whitespace-nowrap">
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EE]">
                    {csvRows.slice(1).map((row, ri) => (
                      <tr key={ri} className="hover:bg-[#F7FAF8]">
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-3 py-2 text-[#52635A] whitespace-nowrap">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <pre className="rounded-xl border border-[#E5EBE7] bg-white p-4 text-xs font-mono text-[#172B24] whitespace-pre-wrap break-words overflow-auto max-h-[68vh] leading-relaxed">
                {textContent}
              </pre>
            )
          ) : (
            <div className="mx-auto max-w-md rounded-xl border border-[#E5EBE7] bg-white p-8 text-center my-10">
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
                <FileText className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-extrabold text-[#172B24]">
                {(ext || 'FILE').toUpperCase()} Download Ready
              </h4>
              <p className="mt-1.5 text-xs text-[#64756B] leading-5">
                Inline browser preview is disabled for Office and archive formats for security and formatting accuracy. Download the file directly to view it locally.
              </p>
              <div className="mt-5">
                <Button variant="primary" size="sm" icon={Download} onClick={() => onDownload(resource)}>
                  Download {fileName}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ResourcePreviewModal;

