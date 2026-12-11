import React, { useState, useEffect, useCallback } from "react";
import type { ActivityLog } from "../../types";
import { dbService } from "../../services/database";
import { ShoppingBag, Box, UserCheck, AlertCircle, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/Card";
import { Button } from "../ui/Button";
import { ListSkeleton } from "../ui/Skeleton";

interface ActivityFeedProps {
  onNavigate?: (page: string, params?: any) => void;
}

export const ActivityFeed: React.FC<ActivityFeedProps> = ({ onNavigate }) => {
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const PAGE_SIZE = 6;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [data, count] = await Promise.all([dbService.getAllActivity(PAGE_SIZE, page * PAGE_SIZE), dbService.getActivityCount()]);
      setActivities(data);
      setTotal(count);
    } catch (err) {
      console.error("Failed to load activity feed", err);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const getIcon = (type: ActivityLog["type"]) => {
    switch (type) {
      case "order":
        return <ShoppingBag className='text-blue-500' size={14} />;
      case "stock":
        return <AlertCircle className='text-amber-500' size={14} />;
      case "auth":
        return <UserCheck className='text-emerald-500' size={14} />;
      default:
        return <Box className='text-slate-500' size={14} />;
    }
  };

  return (
    <Card className='h-[460px] flex flex-col'>
      <CardHeader className='flex flex-row items-center justify-between pb-2 shrink-0'>
        <CardTitle>Activity Feed</CardTitle>
        {onNavigate && (
          <button onClick={() => onNavigate("settings", { activeTab: "logs" })} className='text-xs font-medium text-primary hover:underline hover:text-primary/80 transition-colors cursor-pointer'>
            View All
          </button>
        )}
      </CardHeader>
      <CardContent className='flex-1 flex flex-col min-h-0 pt-0'>
        <div className='overflow-y-auto relative flex-1'>
          {loading && activities.length === 0 ? (
            <ListSkeleton rows={PAGE_SIZE} />
          ) : (
            <div className='space-y-3 pt-1'>
              {activities.map((activity) => (
                <div key={activity.id} className='flex items-start gap-3 group' title={new Date(activity.timestamp).toLocaleString()}>
                  <div className='w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5 group-hover:bg-primary/10 transition-colors'>
                    {getIcon(activity.type)}
                  </div>
                  <div className='flex-1 min-w-0'>
                    <p className='text-xs font-medium text-slate-900 dark:text-white truncate'>
                      <span className='text-primary font-bold'>{activity.user}</span> {activity.action}
                    </p>
                    <p className='text-[11px] text-slate-500 dark:text-slate-400 truncate'>{activity.target}</p>
                    <p className='text-[10px] text-slate-400 mt-0.5 uppercase tracking-wider font-bold'>
                      {new Date(activity.timestamp).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </div>
              ))}
              {activities.length === 0 && <p className='text-center text-sm text-slate-500 py-4'>No activity found.</p>}
            </div>
          )}
        </div>

        <div className='flex items-center justify-between mt-2 pt-2.5 border-t border-slate-100 dark:border-dark-border shrink-0'>
          <span className='text-xs font-medium text-slate-500 dark:text-slate-400'>
            Page {page + 1} of {totalPages}
          </span>
          <div className='flex items-center gap-1'>
            <Button variant='ghost' size='icon' className='h-7 w-7 cursor-pointer' onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0} aria-label='Previous activity page'>
              <ChevronLeft size={15} />
            </Button>
            <Button variant='ghost' size='icon' className='h-7 w-7 cursor-pointer' onClick={() => setPage(page + 1)} disabled={page >= totalPages - 1} aria-label='Next activity page'>
              <ChevronRight size={15} />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
