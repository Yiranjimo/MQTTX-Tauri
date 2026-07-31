// Traffic statistics modal: received/published bytes over time (echarts)
import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal } from 'antd'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { useTranslation } from 'react-i18next'
import { useApp } from '../stores/app'

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

export default function TrafficModal({
  open,
  connectionId,
  onClose,
}: {
  open: boolean
  connectionId: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const traffic = useApp((s) => s.traffic[connectionId]) ?? []
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const [mountTick, setMountTick] = useState(0)

  // bucket bytes per second
  const series = useMemo(() => {
    const buckets = new Map<number, { r: number; p: number }>()
    for (const pt of traffic) {
      const sec = Math.floor(pt.time / 1000) * 1000
      const b = buckets.get(sec) ?? { r: 0, p: 0 }
      b.r += pt.received
      b.p += pt.published
      buckets.set(sec, b)
    }
    const keys = [...buckets.keys()].sort((a, b) => a - b)
    return {
      times: keys.map((k) => new Date(k).toLocaleTimeString()),
      received: keys.map((k) => buckets.get(k)!.r),
      published: keys.map((k) => buckets.get(k)!.p),
    }
  }, [traffic])

  useEffect(() => {
    if (!open || !ref.current) return
    const chart = chartRef.current ?? echarts.init(ref.current)
    chartRef.current = chart
    chart.setOption({
      tooltip: { trigger: 'axis' },
      legend: { data: [t('receivedBytes'), t('publishedBytes')] },
      grid: { left: 50, right: 20, top: 40, bottom: 30 },
      xAxis: { type: 'category', data: series.times },
      yAxis: { type: 'value', name: 'bytes' },
      series: [
        {
          name: t('receivedBytes'),
          type: 'line',
          smooth: true,
          areaStyle: { opacity: 0.15 },
          color: '#34c388',
          data: series.received,
        },
        {
          name: t('publishedBytes'),
          type: 'line',
          smooth: true,
          areaStyle: { opacity: 0.15 },
          color: '#1890ff',
          data: series.published,
        },
      ],
    })
    return () => {
      // keep instance for re-open; dispose on unmount only
    }
  }, [open, series, t, mountTick])

  useEffect(() => {
    return () => {
      chartRef.current?.dispose()
      chartRef.current = null
    }
  }, [])

  return (
    <Modal
      title={t('trafficStats')}
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      afterOpenChange={(o) => {
        if (o) setMountTick((n) => n + 1)
      }}
    >
      <div ref={ref} style={{ width: '100%', height: 360 }} />
    </Modal>
  )
}
