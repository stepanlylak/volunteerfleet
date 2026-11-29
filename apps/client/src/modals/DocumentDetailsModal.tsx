import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { Button, Image, Modal, Spin, Tag, Tooltip, Typography } from 'antd';
import {
  LeftOutlined,
  RightOutlined,
  DownloadOutlined,
  ExportOutlined,
  LinkOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  FileExcelOutlined,
  FileTextOutlined,
  FileOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
} from '@ant-design/icons';
import type { DocumentResponse } from '@volunteerfleet/shared';
import { useDocument } from '../hooks/useDocuments';
import { useIsMobile } from '../hooks/useIsMobile';
import { documentsApi } from '../api/documents.api';
import { formatFileSize } from '../utils/format';
import { DOCUMENT_KIND_LABELS, DOCUMENT_KIND_TAG_COLORS } from '../utils/documentKind';
import { TemplateDocumentView } from '../components/templates/TemplateDocumentView';

interface DocumentDetailsModalProps {
  open: boolean;
  documentIds?: string[];
  documents?: DocumentResponse[];
  initialIndex?: number;
  onClose: () => void;
}

const FORMAT_LABELS: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/heic': 'HEIC',
  'application/msword': 'DOC',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.ms-excel': 'XLS',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
  'text/plain': 'TXT',
  'text/csv': 'CSV',
};

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleString('uk-UA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fileIcon(mimeType?: string | null) {
  if (mimeType === 'application/pdf') return <FilePdfOutlined style={{ color: '#e5484d' }} />;
  if (mimeType?.includes('word')) return <FileWordOutlined style={{ color: '#2563eb' }} />;
  if (mimeType?.includes('excel') || mimeType?.includes('spreadsheet') || mimeType === 'text/csv') {
    return <FileExcelOutlined style={{ color: '#16a34a' }} />;
  }
  if (mimeType === 'text/plain') return <FileTextOutlined />;
  return <FileOutlined />;
}

const isImage = (doc: DocumentResponse) =>
  doc.kind === 'upload' && !!doc.mimeType?.startsWith('image/');
const isPdf = (doc: DocumentResponse) =>
  doc.kind === 'upload' && doc.mimeType === 'application/pdf';

function Facts({ doc }: { doc: DocumentResponse }) {
  const rows: [string, ReactNode][] = [];
  if (doc.kind === 'upload' && doc.mimeType) {
    rows.push(['Формат', FORMAT_LABELS[doc.mimeType] ?? doc.mimeType]);
  }
  if (doc.sizeBytes != null) rows.push(['Розмір', formatFileSize(doc.sizeBytes)]);
  if (doc.templateVersion) {
    rows.push(['Шаблон', doc.templateVersion.templateName]);
    rows.push(['Версія', doc.templateVersion.version]);
  }
  if (doc.kind === 'link' && doc.url) {
    rows.push([
      'Адреса',
      <Typography.Link key="url" href={doc.url} target="_blank" rel="noopener noreferrer">
        {doc.url}
      </Typography.Link>,
    ]);
  }
  if (doc.group?.name) rows.push(['Група', doc.group.name]);
  rows.push(['Додано', formatDate(doc.createdAt)]);
  rows.push(['Ким', doc.createdBy.fullName]);

  return (
    <dl className="doc-viewer__facts">
      {rows.map(([label, value]) => (
        <div key={label} className="doc-viewer__fact">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FileActions({ doc }: { doc: DocumentResponse }) {
  return (
    <>
      <Button
        type="primary"
        icon={<DownloadOutlined />}
        href={documentsApi.getDownloadUrl(doc.id, doc.updatedAt, 'attachment')}
        target="_blank"
      >
        Завантажити
      </Button>
      {(isPdf(doc) || isImage(doc)) && (
        <Button
          icon={<ExportOutlined />}
          href={documentsApi.getDownloadUrl(doc.id, doc.updatedAt, 'inline')}
          target="_blank"
          rel="noopener noreferrer"
        >
          Відкрити в новій вкладці
        </Button>
      )}
    </>
  );
}

function FilePreview({
  doc,
  imageDocuments,
  lightbox,
}: {
  doc: DocumentResponse;
  imageDocuments: DocumentResponse[];
  lightbox: {
    current: number;
    visible: boolean;
    onVisibleChange: (visible: boolean) => void;
    onChange: (index: number) => void;
  };
}) {
  if (isPdf(doc)) {
    return (
      <iframe
        className="doc-viewer__frame"
        src={documentsApi.getDownloadUrl(doc.id, doc.updatedAt, 'inline')}
        title={doc.name}
      />
    );
  }

  if (isImage(doc)) {
    return (
      <div className="doc-viewer__center">
        <Image.PreviewGroup preview={lightbox}>
          {imageDocuments.map((imageDoc) => {
            const isCurrent = imageDoc.id === doc.id;
            return (
              <Image
                key={imageDoc.id}
                className="doc-viewer__image"
                rootClassName={isCurrent ? undefined : 'doc-viewer__image--hidden'}
                src={documentsApi.getDownloadUrl(imageDoc.id, imageDoc.updatedAt, 'inline')}
                alt={imageDoc.name}
                placeholder={<Spin />}
                preview={isCurrent ? true : { visible: false }}
              />
            );
          })}
        </Image.PreviewGroup>
      </div>
    );
  }

  if (doc.kind === 'link') {
    return (
      <div className="doc-viewer__center">
        <div className="doc-viewer__placeholder">
          <LinkOutlined className="doc-viewer__placeholder-icon" />
          <Typography.Title level={5}>Зовнішнє посилання</Typography.Title>
          <Typography.Paragraph type="secondary">
            Документ зберігається на іншому сайті й відкривається в новій вкладці.
          </Typography.Paragraph>
          <Button
            type="primary"
            icon={<LinkOutlined />}
            href={doc.url ?? '#'}
            target="_blank"
            rel="noopener noreferrer"
          >
            Відкрити посилання
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="doc-viewer__center">
      <div className="doc-viewer__placeholder">
        <span className="doc-viewer__placeholder-icon">{fileIcon(doc.mimeType)}</span>
        <Typography.Title level={5}>Перегляд недоступний</Typography.Title>
        <Typography.Paragraph type="secondary">
          Цей формат не відкривається в браузері. Завантажте файл, щоб переглянути його.
        </Typography.Paragraph>
      </div>
    </div>
  );
}

export function DocumentDetailsModal({
  open,
  documentIds,
  documents: documentsProp,
  initialIndex = 0,
  onClose,
}: DocumentDetailsModalProps) {
  const isMobile = useIsMobile();
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const resolvedIds = documentIds ?? documentsProp?.map((d) => d.id) ?? [];
  const currentId = resolvedIds[currentIndex];

  const { data: fetchedDoc, isLoading: isLoadingFetched } = useDocument(
    documentsProp ? undefined : currentId,
  );

  const documents = useMemo(() => {
    if (documentsProp) return documentsProp;
    if (resolvedIds.length === 0) return [];
    if (!fetchedDoc) return [];
    // When only documentIds are provided, each current document is fetched individually.
    // We keep the current document as the single item in the list.
    return [fetchedDoc];
  }, [documentsProp, fetchedDoc, resolvedIds.length]);

  const listedDoc = documents[currentIndex];
  // A template document can be edited from this modal, so it follows the latest saved data
  // instead of the list snapshot the caller passed in.
  const { data: refreshedTemplateDoc } = useDocument(
    documentsProp && listedDoc?.kind === 'template' ? listedDoc.id : undefined,
  );
  const doc = refreshedTemplateDoc ?? listedDoc;
  const isLoading = documentsProp ? false : isLoadingFetched;

  // Reset index and fullscreen state when modal opens or input changes;
  // on mobile the preview starts fullscreen right away.
  useEffect(() => {
    if (open) {
      setCurrentIndex(initialIndex);
      setIsFullscreen(isMobile);
      setLightboxOpen(false);
    }
  }, [open, initialIndex, resolvedIds.length, isMobile]);

  const hasMultiple = documents.length > 1;

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : documents.length - 1));
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev < documents.length - 1 ? prev + 1 : 0));
  };

  const imageDocuments = useMemo(() => documents.filter(isImage), [documents]);
  const currentImageIndex = Math.max(
    0,
    imageDocuments.findIndex((d) => d.id === doc?.id),
  );

  const handleLightboxChange = (nextIndex: number) => {
    const nextDoc = imageDocuments[nextIndex];
    if (!nextDoc) return;
    const nextDocumentIndex = documents.findIndex((d) => d.id === nextDoc.id);
    if (nextDocumentIndex !== -1) {
      setCurrentIndex(nextDocumentIndex);
    }
  };

  if (!open || documents.length === 0) {
    return null;
  }

  const layout = (preview: ReactNode, actions: ReactNode, stageVariant?: 'sheet') => (
    <div className={`doc-viewer${isFullscreen ? ' doc-viewer--fullscreen' : ''}`}>
      <aside className="doc-viewer__aside">
        {actions && <div className="doc-viewer__actions">{actions}</div>}
        <Facts doc={doc!} />
        {hasMultiple && (
          <div className="doc-viewer__pager">
            <Button icon={<LeftOutlined />} onClick={handlePrev} aria-label="Попередній" />
            <Typography.Text>
              {currentIndex + 1} з {documents.length}
            </Typography.Text>
            <Button icon={<RightOutlined />} onClick={handleNext} aria-label="Наступний" />
          </div>
        )}
      </aside>
      <section
        className={`doc-viewer__stage${stageVariant ? ` doc-viewer__stage--${stageVariant}` : ''}`}
        aria-label="Перегляд"
      >
        {preview}
      </section>
    </div>
  );

  return (
    <Modal
      open={open}
      // The title row keeps the close button off the preview's own toolbar
      // and holds the fullscreen toggle right next to it.
      title={
        <div className="doc-viewer__header">
          <Typography.Text className="doc-viewer__header-name" ellipsis={{ tooltip: doc?.name }}>
            {doc?.name ?? 'Документ'}
          </Typography.Text>
          {doc && (
            <Tag color={DOCUMENT_KIND_TAG_COLORS[doc.kind]} className="doc-viewer__header-tag">
              {DOCUMENT_KIND_LABELS[doc.kind]}
            </Tag>
          )}
          {!isMobile && (
            <Tooltip title={isFullscreen ? 'Вийти з повноекранного режиму' : 'На весь екран'}>
              <Button
                type="text"
                icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                onClick={() => setIsFullscreen((prev) => !prev)}
                aria-label={isFullscreen ? 'Вийти з повноекрану' : 'Повноекранний режим'}
              />
            </Tooltip>
          )}
        </div>
      }
      onCancel={onClose}
      footer={null}
      width={isFullscreen ? 'calc(100vw - 16px)' : 1120}
      style={
        isFullscreen ? { top: 8, maxWidth: 'calc(100vw - 16px)', paddingBottom: 0 } : { top: 32 }
      }
      destroyOnHidden
    >
      {isLoading || !doc ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin size="large" />
        </div>
      ) : doc.kind === 'template' ? (
        <TemplateDocumentView key={doc.id} doc={doc}>
          {({ preview, actions }) => layout(preview, actions, 'sheet')}
        </TemplateDocumentView>
      ) : (
        layout(
          <FilePreview
            doc={doc}
            imageDocuments={imageDocuments}
            lightbox={{
              current: currentImageIndex,
              visible: lightboxOpen,
              onVisibleChange: setLightboxOpen,
              onChange: handleLightboxChange,
            }}
          />,
          // A link's only action, opening it, sits in the preview itself.
          doc.kind === 'link' ? null : <FileActions doc={doc} />,
        )
      )}
    </Modal>
  );
}
