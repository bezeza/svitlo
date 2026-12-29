package io.github.bezeza.svitlo;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Фонове оновлення даних раз на 15 хвилин (частіше Android не дозволяє). */
public class RefreshJob extends JobService {
    private static final int PERIODIC = 1, ONCE = 2;

    static void schedule(Context c) {
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(PERIODIC) != null) return;
        jobs.schedule(job(c, PERIODIC).setPeriodic(15 * 60_000L).setPersisted(true).build());
    }

    static void now(Context c) {
        c.getSystemService(JobScheduler.class).schedule(job(c, ONCE).setOverrideDeadline(60_000L).build());
    }

    static void cancel(Context c) {
        c.getSystemService(JobScheduler.class).cancelAll();
    }

    private static JobInfo.Builder job(Context c, int id) {
        return new JobInfo.Builder(id, new ComponentName(c, RefreshJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        // ні віджетів, ні сповіщень: качати графік нікому, і завдання більше не потрібне
        if (!SvitloWidget.hasWidgets(this) && Notices.lead(this) == 0) {
            cancel(this);
            return false;
        }
        new Thread(() -> {
            Store.refresh(this);
            SvitloWidget.draw(this);
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
