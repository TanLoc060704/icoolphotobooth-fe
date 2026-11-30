import { useEffect, useMemo, useRef, useState } from 'react'
import { createPrintPayment, getDownload, getGallery, getPrintPackages, getPrintStatus, getPublicSession } from '../../services/sessionApi.js'
import './BoothDownloadScreen.css'

const POLL_INTERVAL_MS = 3000
const QR_IMAGE_URL = 'https://api.qrserver.com/v1/create-qr-code/?size=360x360&data='
const PAID_STATUSES = new Set(['PAID', 'SUCCESS', 'COMPLETED'])
const STOPPED_STATUSES = new Set(['CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED'])

const paymentStatus = (payment) => String(payment?.status || '').toUpperCase()
const formatMoney = (amount, currency = 'VND') => new Intl.NumberFormat('vi-VN', {
  style: 'currency', currency,
}).format(Number(amount || 0))

export default function BoothDownloadScreen({ qrCodeToken, kiosk = false, downloadQrUrl, onPaidClose }) {
  const [session, setSession] = useState(null)
  const [gallery, setGallery] = useState(null)
  const [payment, setPayment] = useState(null)
  const [loading, setLoading] = useState(true)
  const [creatingPayment, setCreatingPayment] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [packages, setPackages] = useState(null)
  const [packagesError, setPackagesError] = useState('')
  const [packageId, setPackageId] = useState(null)
  const [packagesRetry, setPackagesRetry] = useState(0)
  const [showDownloadQr, setShowDownloadQr] = useState(false)
  const idempotencyKey = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    getPrintPackages({ kiosk, qrCodeToken, signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setPackages(items)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setPackagesError(error.message)
      })
    return () => controller.abort()
  }, [kiosk, packagesRetry, qrCodeToken])

  const finalImageUrl = useMemo(() => gallery?.finalImageUrl
    || gallery?.photos?.find((photo) => String(photo?.type || '').toUpperCase() === 'FINAL')?.imageUrl,
  [gallery])
  const paid = PAID_STATUSES.has(paymentStatus(payment))

  useEffect(() => {
    if (!paid || !onPaidClose) return
    const timer = window.setTimeout(onPaidClose, 5000)
    return () => window.clearTimeout(timer)
  }, [paid, onPaidClose])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      getPublicSession(qrCodeToken, { signal: controller.signal }),
      getGallery(qrCodeToken, { signal: controller.signal }),
    ]).then(([sessionData, galleryData]) => {
      setSession(sessionData)
      setGallery(galleryData)
    }).catch((requestError) => {
      if (!controller.signal.aborted) setError(requestError instanceof Error ? requestError.message : 'Không thể tải ảnh.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [qrCodeToken])

  useEffect(() => {
    if (!session?.id) return undefined
    const controller = new AbortController()
    getPrintStatus(session.id, { signal: controller.signal })
      .then((status) => {
        if (status?.qrCode || PAID_STATUSES.has(paymentStatus(status))) setPayment(status)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [session?.id])

  useEffect(() => {
    const status = paymentStatus(payment)
    if (!session?.id || !payment || PAID_STATUSES.has(status) || STOPPED_STATUSES.has(status)) return undefined
    const controller = new AbortController()
    const timer = window.setInterval(() => {
      getPrintStatus(session.id, { signal: controller.signal })
        .then((result) => {
          if (controller.signal.aborted) return
          if (payment.orderCode && result.orderCode && String(payment.orderCode) !== String(result.orderCode)) {
            setStatusError('API trả về trạng thái của đơn thanh toán khác.')
            return
          }
          setStatusError('')
          setPayment((previous) => ({
            ...previous,
            ...Object.fromEntries(Object.entries(result).filter(([, value]) => value != null && value !== '')),
          }))
        })
        .catch((requestError) => {
          if (!controller.signal.aborted) setStatusError(requestError instanceof Error ? requestError.message : 'Không thể kiểm tra thanh toán.')
        })
    }, POLL_INTERVAL_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [payment, session?.id])

  const handleCreatePayment = async () => {
    if (!session?.id) return setError('Không tìm thấy sessionId của phiên chụp.')
    if (!packages?.some((item) => item.id === packageId)) return
    setCreatingPayment(true)
    setError('')
    setStatusError('')
    try {
      idempotencyKey.current ||= globalThis.crypto?.randomUUID?.() || `print-${new Date().getTime()}`
      setPayment(await createPrintPayment(session.id, packageId, idempotencyKey.current))
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Không thể tạo đơn thanh toán.')
    } finally {
      setCreatingPayment(false)
    }
  }

  const handleDownload = async () => {
    setDownloading(true)
    setError('')
    try {
      const download = await getDownload(qrCodeToken)
      const url = download?.downloadUrl || download?.url || download?.finalImageUrl || finalImageUrl
      if (!url) throw new Error('Ảnh chưa sẵn sàng để tải.')
      window.location.assign(url)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Không thể tải ảnh.')
    } finally {
      setDownloading(false)
    }
  }

  if (loading) return <main className="booth-page booth-centered"><i className="pi pi-spin pi-spinner" /><p>Đang tải ảnh của bạn...</p></main>

  return (
    <main className={`booth-page${kiosk ? ' booth-page-kiosk' : ''}`}>
      <section className="booth-card">
        <header><span>ICool Photobooth</span><h1>{kiosk ? 'In ảnh của bạn' : 'Khoảnh khắc của bạn'}</h1>{!kiosk && <p>Tải ảnh về máy hoặc thanh toán để in ảnh ngay tại booth.</p>}</header>
        {finalImageUrl ? <img className="booth-photo" src={finalImageUrl} alt="Ảnh photobooth hoàn chỉnh" /> : <div className="booth-empty"><i className="pi pi-image" /><span>Ảnh đang được xử lý</span></div>}
        {error && <div className="booth-error"><i className="pi pi-exclamation-circle" /> {error}</div>}
        {payment && !paid && statusError && <div className="booth-error" role="status">{statusError}</div>}
        {!payment && (
          <fieldset className="booth-packages" disabled={creatingPayment}>
            <legend>Chọn gói in ảnh</legend>
            {packagesError ? (
              <div role="status">
                <p>{packagesError}</p>
                <button className="retry-payment" onClick={() => { setPackagesError(''); setPackagesRetry((value) => value + 1) }}>Thử lại</button>
              </div>
            ) : !packages ? <p role="status">Đang tải gói in…</p> : !packages.length ? <p>Hiện chưa có gói in khả dụng.</p> : (
              packages.map((item) => (
                <label className="booth-package" key={item.id}>
                  <input type="radio" name="print-package" checked={item.id === packageId} onChange={() => {
                    setPackageId(item.id)
                    idempotencyKey.current = null
                  }} />
                  <span><strong>{item.name}</strong><small>{item.printQuantity} bản</small></span>
                  <strong className="booth-package-price">{formatMoney(item.price)}</strong>
                </label>
              ))
            )}
          </fieldset>
        )}
        <div className="booth-actions">
          {kiosk && downloadQrUrl && (
            <button type="button" className="booth-button booth-download" aria-expanded={showDownloadQr} aria-controls="booth-download-qr" onClick={() => setShowDownloadQr((shown) => !shown)}>
              <i className="pi pi-qrcode" /> {showDownloadQr ? 'Ẩn QR tải ảnh' : 'Tải ảnh'}
            </button>
          )}
          {!kiosk && <button className="booth-button booth-download" disabled={!finalImageUrl || downloading} onClick={handleDownload}><i className={downloading ? 'pi pi-spin pi-spinner' : 'pi pi-download'} />{downloading ? 'Đang tải...' : 'Tải ảnh'}</button>}
          {!payment && <button className="booth-button booth-print" disabled={creatingPayment || packageId === null} onClick={handleCreatePayment}><i className={creatingPayment ? 'pi pi-spin pi-spinner' : 'pi pi-print'} />{creatingPayment ? 'Đang tạo đơn...' : 'Thanh toán để in'}</button>}
        </div>
        {showDownloadQr && (
          <section id="booth-download-qr" className="payment-box booth-download-qr">
            <h2>Quét QR để tải ảnh</h2>
            <img src={downloadQrUrl} alt="Mã QR tải ảnh về điện thoại" />
          </section>
        )}

        {payment && !paid && (
          <section className="payment-box">
            <h2>Quét mã để thanh toán</h2>
            <p className="payment-amount">{formatMoney(payment.amount, payment.currency)}</p>
            {payment.qrCode && <img src={`${QR_IMAGE_URL}${encodeURIComponent(payment.qrCode)}`} alt="Mã QR thanh toán ZaloPay" />}
            {!STOPPED_STATUSES.has(paymentStatus(payment)) && <p className="payment-wait"><i className="pi pi-spin pi-spinner" /> Đang chờ xác nhận thanh toán...</p>}
            {STOPPED_STATUSES.has(paymentStatus(payment)) && <button className="retry-payment" onClick={() => { setPayment(null); idempotencyKey.current = null }}>Tạo lại đơn thanh toán</button>}
          </section>
        )}

        {paid && <section className="payment-success"><i className="pi pi-check-circle" /><h2>Thanh toán thành công!</h2><p>Yêu cầu in ảnh đã được ghi nhận. Vui lòng nhận ảnh tại booth.</p></section>}
      </section>
    </main>
  )
}
