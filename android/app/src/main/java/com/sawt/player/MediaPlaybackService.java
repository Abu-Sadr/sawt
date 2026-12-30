package com.sawt.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import java.io.IOException;

public class MediaPlaybackService extends Service {
    public static final String ACTION_CONTROL = "com.sawt.player.MEDIA_CONTROL";
    public static final String ACTION_STATUS = "com.sawt.player.MEDIA_STATUS";
    public static final String EXTRA_CONTROL = "control";
    public static final String ACTION_PREPARE = "com.sawt.player.PREPARE";
    public static final String ACTION_UNLOAD = "com.sawt.player.UNLOAD";
    public static final String ACTION_LOAD = "com.sawt.player.LOAD";
    public static final String ACTION_PLAY = "com.sawt.player.PLAY";
    public static final String ACTION_PAUSE = "com.sawt.player.PAUSE";
    public static final String ACTION_SEEK = "com.sawt.player.SEEK";
    public static final String ACTION_STOP = "com.sawt.player.STOP";
    public static final String ACTION_VOLUME = "com.sawt.player.VOLUME";
    public static final String ACTION_MODES = "com.sawt.player.MODES";
    public static final String ACTION_TOGGLE_REPEAT = "com.sawt.player.TOGGLE_REPEAT";
    public static final String ACTION_TOGGLE_SHUFFLE = "com.sawt.player.TOGGLE_SHUFFLE";

    public static final String EXTRA_URI = "uri";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_POSITION = "position";
    public static final String EXTRA_AUTOPLAY = "autoPlay";
    public static final String EXTRA_DURATION = "duration";
    public static final String EXTRA_PLAYING = "playing";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_REPEAT = "repeat";
    public static final String EXTRA_SHUFFLE = "shuffle";

    public static final String PREFS = "sawt_native_player";
    private static final String CHANNEL_ID = "sawt_media_playback";
    private static final int NOTIFICATION_ID = 4107;
    private static final long STATUS_INTERVAL_MS = 1000;

    // очередь {id, uri, title}: переключение без участия WebView
    static volatile java.util.List<String[]> queue = new java.util.ArrayList<>();

    private int queueIndex() {
        if (queue.isEmpty()) queue = readQueue(getSharedPreferences("sawt-queue", MODE_PRIVATE).getString("items", "[]"));
        java.util.List<String[]> q = queue;
        for (int i = 0; i < q.size(); i++) if (q.get(i)[1].equals(sourceUri)) return i;
        String current = getSharedPreferences("sawt-queue", MODE_PRIVATE).getString("title", "");
        for (int i = 0; i < q.size(); i++) if (q.get(i)[2].equals(current)) return i;
        return -1;
    }

    static java.util.List<String[]> readQueue(String json) {
        java.util.List<String[]> list = new java.util.ArrayList<>();
        try {
            org.json.JSONArray items = new org.json.JSONArray(json);
            for (int i = 0; i < items.length(); i++) {
                org.json.JSONObject o = items.getJSONObject(i);
                list.add(new String[] { o.getString("id"), o.getString("uri"), o.getString("title") });
            }
        } catch (org.json.JSONException e) {
            list.clear();
        }
        return list;
    }

    private boolean skip(int dir, boolean ended) {
        java.util.List<String[]> q = queue;
        int i = queueIndex();
        if (mediaPlayer == null || i < 0) return false;
        int size = q.size();
        int n = i + dir;
        if (shuffleEnabled && size > 1) n = (i + 1 + new java.util.Random().nextInt(size - 1)) % size;
        else if (ended && "off".equals(repeatMode) && n >= size) return false;
        String[] next = q.get((n + size) % size);
        loadSource(startIntent(this, ACTION_LOAD)
            .putExtra(EXTRA_URI, next[1]).putExtra(EXTRA_TITLE, next[2])
            .putExtra(EXTRA_VOLUME, volume).putExtra(EXTRA_AUTOPLAY, true));
        sendBroadcast(new Intent(ACTION_CONTROL).setPackage(getPackageName())
            .putExtra(EXTRA_CONTROL, "trackchange").putExtra("trackId", next[0]));
        return true;
    }

    private void toggleMode(String mode) {
        if ("shuffle".equals(mode)) shuffleEnabled = !shuffleEnabled;
        else repeatMode = "off".equals(repeatMode) ? "all" : "all".equals(repeatMode) ? "one" : "off";
        updatePlayerLooping();
        persistModes();
        persistState();
        sendControl(mode);
        updateSessionAndNotification();
        sendStatus();
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaSessionCompat mediaSession;
    private MediaPlayer mediaPlayer;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private AudioAttributes audioAttributes;
    private String title = "Sawt";
    private String sourceUri = "";
    private String state = "idle";
    private long position;
    private long duration;
    private long stateUpdatedAt;
    private float volume = 1f;
    private boolean wantsPlay;
    private boolean hasAudioFocus;
    private boolean foreground;
    private boolean prepared;
    private boolean modeSyncOnly;
    private String repeatMode = "off";
    private boolean shuffleEnabled;

    private final Runnable statusTicker = new Runnable() {
        @Override
        public void run() {
            if (mediaPlayer == null || !mediaPlayer.isPlaying()) return;
            position = currentPosition();
            stateUpdatedAt = SystemClock.elapsedRealtime();
            persistState();
            updateSessionAndNotification();
            sendStatus();
            handler.postDelayed(this, STATUS_INTERVAL_MS);
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            if (mediaPlayer != null) mediaPlayer.setVolume(volume, volume);
            if (wantsPlay) startNativePlayback();
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (mediaPlayer != null && isPrepared()) mediaPlayer.setVolume(volume * 0.2f, volume * 0.2f);
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            pauseForFocusLoss();
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            wantsPlay = false;
            pauseNative(true);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        audioAttributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
        audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(audioAttributes)
            .setOnAudioFocusChangeListener(focusChangeListener, handler)
            .setWillPauseWhenDucked(true)
            .build();

        mediaSession = new MediaSessionCompat(this, "SawtPlayback");
        mediaSession.setFlags(
            MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                if (mediaPlayer == null) {
                    state = "webview_playing";
                    sendControl("play");
                    updateSessionAndNotification();
                    persistState();
                } else {
                    playNative();
                }
            }

            @Override
            public void onPause() {
                if (mediaPlayer == null) {
                    state = "webview_paused";
                    updateSessionAndNotification();
                    persistState();
                    sendStatus();
                    sendControl("pause");
                } else {
                    pauseNative(true);
                }
            }

            @Override
            public void onSeekTo(long seekPosition) {
                if (mediaPlayer == null) {
                    position = Math.max(0, seekPosition);
                    persistState();
                    updateSessionAndNotification();
                    sendControl("seekto", position);
                } else seekNative(seekPosition);
            }

            @Override
            public void onSkipToNext() {
                if (!skip(1, false)) sendControl("nexttrack");
            }

            @Override
            public void onSkipToPrevious() {
                if (!skip(-1, false)) sendControl("previoustrack");
            }

            @Override
            public void onCustomAction(String action, android.os.Bundle extras) {
                toggleMode(action);
            }

            @Override
            public void onStop() {
                stopNative();
                sendControl("pause");
            }
        });
        mediaSession.setActive(true);
        android.content.SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String savedRepeat = prefs.getString("repeat", "off");
        repeatMode = "all".equals(savedRepeat) || "one".equals(savedRepeat) ? savedRepeat : "off";
        shuffleEnabled = prefs.getBoolean("shuffle", false);
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_PLAY : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopNative();
            stopForeground(STOP_FOREGROUND_REMOVE);
            foreground = false;
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_MODES.equals(action)) {
            if (intent != null) {
                String requestedRepeat = intent.getStringExtra(EXTRA_REPEAT);
                if ("off".equals(requestedRepeat) || "all".equals(requestedRepeat) || "one".equals(requestedRepeat)) {
                    repeatMode = requestedRepeat;
                }
                shuffleEnabled = intent.getBooleanExtra(EXTRA_SHUFFLE, shuffleEnabled);
            }
            updatePlayerLooping();
            persistModes();
            if (foreground) updateSessionAndNotification();
            else {
                modeSyncOnly = true;
                stopSelf(startId);
            }
            return START_NOT_STICKY;
        }

        ensureForeground();
        if (ACTION_PREPARE.equals(action)) {
            if (intent != null) {
                title = intent.getStringExtra(EXTRA_TITLE) == null ? title : intent.getStringExtra(EXTRA_TITLE);
                position = Math.max(0, intent.getLongExtra(EXTRA_POSITION, position));
                state = intent.getBooleanExtra(EXTRA_PLAYING, false) ? "webview_playing" : "webview_paused";
            }
            persistState();
            updateSessionAndNotification();
            sendStatus();
        } else if (ACTION_LOAD.equals(action)) {
            loadSource(intent);
        } else if (ACTION_UNLOAD.equals(action)) {
            releasePlayer();
            if (intent != null) {
                title = intent.getStringExtra(EXTRA_TITLE) == null ? title : intent.getStringExtra(EXTRA_TITLE);
                position = Math.max(0, intent.getLongExtra(EXTRA_POSITION, position));
                state = intent.getBooleanExtra(EXTRA_PLAYING, false) ? "webview_playing" : "webview_paused";
            } else {
                state = "webview_paused";
            }
            persistState();
            updateSessionAndNotification();
            sendStatus();
        } else if (ACTION_PLAY.equals(action)) {
            if (mediaPlayer == null) {
                state = "webview_playing";
                updateSessionAndNotification();
                persistState();
                sendControl("play");
            } else playNative();
        } else if (ACTION_PAUSE.equals(action)) {
            if (mediaPlayer == null) {
                state = "webview_paused";
                updateSessionAndNotification();
                persistState();
                sendControl("pause");
            } else pauseNative(true);
        } else if (ACTION_SEEK.equals(action)) {
            seekNative(intent == null ? 0 : intent.getLongExtra(EXTRA_POSITION, 0));
        } else if (ACTION_VOLUME.equals(action) && intent != null) {
            volume = intent.getFloatExtra(EXTRA_VOLUME, volume);
            if (mediaPlayer != null) mediaPlayer.setVolume(volume, volume);
        } else if (ACTION_TOGGLE_REPEAT.equals(action)) {
            repeatMode = "off".equals(repeatMode) ? "all" : "all".equals(repeatMode) ? "one" : "off";
            updatePlayerLooping();
            persistModes();
            persistState();
            sendControl("repeat");
        } else if (ACTION_TOGGLE_SHUFFLE.equals(action)) {
            shuffleEnabled = !shuffleEnabled;
            persistState();
            sendControl("shuffle");
        }
        updateSessionAndNotification();
        sendStatus();
        return START_NOT_STICKY;
    }

    private void loadSource(Intent intent) {
        releasePlayer();
        sourceUri = intent.getStringExtra(EXTRA_URI);
        getSharedPreferences("sawt-queue", MODE_PRIVATE).edit().putString("title", intent.getStringExtra(EXTRA_TITLE)).apply();
        title = intent.getStringExtra(EXTRA_TITLE) == null ? "Sawt" : intent.getStringExtra(EXTRA_TITLE);
        position = Math.max(0, intent.getLongExtra(EXTRA_POSITION, 0));
        wantsPlay = intent.getBooleanExtra(EXTRA_AUTOPLAY, true);
        volume = intent.getFloatExtra(EXTRA_VOLUME, 1f);
        duration = 0;
        if (sourceUri == null || sourceUri.trim().isEmpty()) {
            fail("Пустой адрес аудиофайла.");
            return;
        }

        state = "preparing";
        try {
            MediaPlayer player = new MediaPlayer();
            mediaPlayer = player;
            player.setAudioAttributes(audioAttributes);
            player.setVolume(volume, volume);
            player.setOnPreparedListener(preparedPlayer -> {
                if (preparedPlayer != mediaPlayer) return;
                prepared = true;
                updatePlayerLooping();
                duration = Math.max(0, preparedPlayer.getDuration());
                if (position > 0) preparedPlayer.seekTo((int) Math.min(position, duration));
                if (wantsPlay) startNativePlayback();
                else {
                    state = "paused";
                    stateUpdatedAt = SystemClock.elapsedRealtime();
                    updateSessionAndNotification();
                    persistState();
                    sendStatus();
                }
            });
            player.setOnCompletionListener(completedPlayer -> {
                if (completedPlayer != mediaPlayer) return;
                // Handle a mode change arriving at the end of playback.
                if ("one".equals(repeatMode) && wantsPlay) {
                    position = 0;
                    updatePlayerLooping();
                    startNativePlayback();
                    return;
                }
                if (skip(1, true)) return;
                position = duration;
                wantsPlay = false;
                state = "ended";
                stateUpdatedAt = SystemClock.elapsedRealtime();
                releaseAudioFocus();
                releaseWakeLock();
                handler.removeCallbacks(statusTicker);
                updateSessionAndNotification();
                refreshNotification();
                persistState();
                sendControl("ended");
                sendStatus();
            });
            player.setOnSeekCompleteListener(seekedPlayer -> {
                position = currentPosition();
                stateUpdatedAt = SystemClock.elapsedRealtime();
                updateSessionAndNotification();
                persistState();
                sendStatus();
            });
            player.setOnErrorListener((failedPlayer, what, extra) -> {
                fail("MediaPlayer error " + what + "/" + extra);
                return true;
            });

            Uri uri = Uri.parse(sourceUri);
            String scheme = uri.getScheme();
            if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                player.setDataSource(sourceUri);
            } else if (scheme != null) {
                player.setDataSource(this, uri);
            } else {
                player.setDataSource(sourceUri);
            }
            player.prepareAsync();
        } catch (IOException | IllegalArgumentException | SecurityException exception) {
            fail("Не удалось открыть источник: " + exception.getMessage());
            return;
        }
        updateSessionAndNotification();
        refreshNotification();
        persistState();
    }

    private void updatePlayerLooping() {
        if (mediaPlayer != null && isPrepared()) {
            mediaPlayer.setLooping("one".equals(repeatMode));
        }
    }

    private void playNative() {
        wantsPlay = true;
        if (mediaPlayer == null) {
            state = "webview_playing";
            persistState();
            updateSessionAndNotification();
            sendControl("play");
            sendStatus();
            return;
        }
        if (isPrepared()) startNativePlayback();
        else {
            state = "preparing";
            persistState();
            updateSessionAndNotification();
        }
    }

    private void startNativePlayback() {
        if (mediaPlayer == null || !isPrepared()) return;
        if (!requestAudioFocus()) {
            wantsPlay = false;
            state = "focus_denied";
            releaseWakeLock();
            persistState();
            updateSessionAndNotification();
            sendStatus();
            return;
        }
        try {
            mediaPlayer.setVolume(volume, volume);
            if (!mediaPlayer.isPlaying()) mediaPlayer.start();
            wantsPlay = true;
            state = "playing";
            position = currentPosition();
            stateUpdatedAt = SystemClock.elapsedRealtime();
            acquireWakeLock();
            handler.removeCallbacks(statusTicker);
            handler.postDelayed(statusTicker, STATUS_INTERVAL_MS);
            updateSessionAndNotification();
            persistState();
            sendStatus();
        } catch (IllegalStateException exception) {
            fail("MediaPlayer не смог начать воспроизведение: " + exception.getMessage());
        }
    }

    private void pauseNative(boolean abandonFocus) {
        wantsPlay = false;
        if (mediaPlayer != null && isPrepared()) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.pause();
                position = currentPosition();
                state = "paused";
            } catch (IllegalStateException exception) {
                state = "error";
            }
        } else if (mediaPlayer == null) {
            state = "idle";
        }
        stateUpdatedAt = SystemClock.elapsedRealtime();
        handler.removeCallbacks(statusTicker);
        releaseWakeLock();
        if (abandonFocus) releaseAudioFocus();
        updateSessionAndNotification();
        persistState();
        sendStatus();
    }

    private void pauseForFocusLoss() {
        if (mediaPlayer != null && isPrepared()) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.pause();
                position = currentPosition();
                state = "focus_lost";
            } catch (IllegalStateException exception) {
                state = "error";
                wantsPlay = false;
            }
        }
        handler.removeCallbacks(statusTicker);
        releaseWakeLock();
        stateUpdatedAt = SystemClock.elapsedRealtime();
        updateSessionAndNotification();
        persistState();
        sendStatus();
    }

    private void seekNative(long seekPosition) {
        position = Math.max(0, seekPosition);
        if (mediaPlayer != null && isPrepared()) {
            try {
                mediaPlayer.seekTo((int) Math.min(position, duration > 0 ? duration : position));
                position = currentPosition();
            } catch (IllegalStateException exception) {
                state = "error";
            }
        }
        stateUpdatedAt = SystemClock.elapsedRealtime();
        updateSessionAndNotification();
        persistState();
        sendStatus();
    }

    private void stopNative() {
        wantsPlay = false;
        releasePlayer();
        state = "stopped";
        position = 0;
        duration = 0;
        releaseAudioFocus();
        releaseWakeLock();
        handler.removeCallbacks(statusTicker);
        updateSessionAndNotification();
        persistState();
        sendStatus();
    }

    private void releasePlayer() {
        handler.removeCallbacks(statusTicker);
        prepared = false;
        if (mediaPlayer != null) {
            mediaPlayer.setOnPreparedListener(null);
            mediaPlayer.setOnCompletionListener(null);
            mediaPlayer.setOnErrorListener(null);
            mediaPlayer.release();
            mediaPlayer = null;
        }
        releaseAudioFocus();
        releaseWakeLock();
    }

    private boolean requestAudioFocus() {
        if (hasAudioFocus) return true;
        int result = audioManager.requestAudioFocus(audioFocusRequest);
        hasAudioFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        return hasAudioFocus;
    }

    private void releaseAudioFocus() {
        if (hasAudioFocus && audioManager != null && audioFocusRequest != null) {
            audioManager.abandonAudioFocusRequest(audioFocusRequest);
        }
        hasAudioFocus = false;
    }

    private boolean isPrepared() {
        return mediaPlayer != null && prepared;
    }

    private long currentPosition() {
        if (mediaPlayer != null && isPrepared()) {
            try {
                return Math.max(0, mediaPlayer.getCurrentPosition());
            } catch (IllegalStateException ignored) {
                return position;
            }
        }
        return position;
    }

    private void fail(String message) {
        wantsPlay = false;
        releasePlayer();
        state = "error";
        releaseAudioFocus();
        releaseWakeLock();
        handler.removeCallbacks(statusTicker);
        updateSessionAndNotification();
        persistState(message);
        sendStatus();
    }

    private void acquireWakeLock() {
        if (wakeLock == null) {
            PowerManager powerManager = getSystemService(PowerManager.class);
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Sawt:NativeMediaPlayer");
            wakeLock.setReferenceCounted(false);
        }
        if (!wakeLock.isHeld()) wakeLock.acquire();
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    }

    private void ensureForeground() {
        if (foreground) return;
        startForeground(NOTIFICATION_ID, buildNotification());
        foreground = true;
    }

    private void updateSessionAndNotification() {
        if (mediaSession == null) return;
        position = currentPosition();
        if (mediaPlayer != null && isPrepared()) duration = Math.max(0, mediaPlayer.getDuration());
        mediaSession.setMetadata(new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, "Sawt")
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration)
            .build());
        long actions = PlaybackStateCompat.ACTION_PLAY
            | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE
            | PlaybackStateCompat.ACTION_SEEK_TO
            | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
            | PlaybackStateCompat.ACTION_STOP;
        int playbackState = isPlayingState()
            ? PlaybackStateCompat.STATE_PLAYING
            : "preparing".equals(state) ? PlaybackStateCompat.STATE_BUFFERING : PlaybackStateCompat.STATE_PAUSED;
        mediaSession.setPlaybackState(new PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(playbackState, position, isPlayingState() ? 1f : 0f)
            .addCustomAction("shuffle", shuffleEnabled ? "Перемешивание включено" : "Перемешивание выключено",
                shuffleEnabled ? R.drawable.ic_shuffle_active : R.drawable.ic_shuffle)
            .addCustomAction("repeat", "Повтор", "one".equals(repeatMode) ? R.drawable.ic_repeat_one_active
                : "all".equals(repeatMode) ? R.drawable.ic_repeat_active : R.drawable.ic_repeat)
            .build());
        refreshNotification();
    }

    private Notification buildNotification() {
        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent contentIntent = launchIntent == null ? null : PendingIntent.getActivity(
            this, 0, launchIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        boolean playing = isPlayingState();
        PendingIntent playbackIntent = PendingIntent.getService(
            this, 1, startIntent(this, playing ? ACTION_PAUSE : ACTION_PLAY),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent shuffleIntent = PendingIntent.getService(
            this, 3, startIntent(this, ACTION_TOGGLE_SHUFFLE),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent repeatIntent = PendingIntent.getService(
            this, 4, startIntent(this, ACTION_TOGGLE_REPEAT),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_sawt_play)
            .setContentTitle(title)
            .setContentText("Sawt")
            .setContentIntent(contentIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(new NotificationCompat.Action(
                playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Пауза" : "Воспроизвести", playbackIntent))
            .addAction(new NotificationCompat.Action(
                shuffleEnabled ? R.drawable.ic_shuffle_active : R.drawable.ic_shuffle,
                shuffleEnabled ? "Перемешивание включено" : "Перемешивание выключено", shuffleIntent))
            .addAction(new NotificationCompat.Action(
                "one".equals(repeatMode) ? R.drawable.ic_repeat_one_active
                    : "all".equals(repeatMode) ? R.drawable.ic_repeat_active : R.drawable.ic_repeat,
                "one".equals(repeatMode) ? "Повтор одного трека"
                    : "all".equals(repeatMode) ? "Повтор плейлиста" : "Повтор выключен", repeatIntent))
            .setStyle(new MediaStyle().setMediaSession(mediaSession.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    private void refreshNotification() {
        if (foreground) getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification());
    }

    private void persistState() {
        persistState("");
    }

    private void persistState(String error) {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
            .putString("title", title)
            .putString("uri", sourceUri)
            .putString("state", state)
            .putString("error", error)
            .putBoolean("isPlaying", isPlayingState())
            .putLong("position", position)
            .putLong("duration", duration)
            .putString("repeat", repeatMode)
            .putBoolean("shuffle", shuffleEnabled)
            .apply();
    }

    private void persistModes() {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
            .putString("repeat", repeatMode)
            .putBoolean("shuffle", shuffleEnabled)
            .apply();
    }

    private void sendStatus() {
        Intent intent = new Intent(ACTION_STATUS)
            .setPackage(getPackageName())
            .putExtra("title", title)
            .putExtra("state", state)
            .putExtra("isPlaying", isPlayingState())
            .putExtra("position", position)
            .putExtra("duration", duration)
            .putExtra("error", getSharedPreferences(PREFS, MODE_PRIVATE).getString("error", ""))
            .putExtra(EXTRA_REPEAT, repeatMode)
            .putExtra(EXTRA_SHUFFLE, shuffleEnabled);
        sendBroadcast(intent);
    }

    private boolean isPlayingState() {
        return "playing".equals(state) || "webview_playing".equals(state);
    }

    private void sendControl(String action) {
        sendControl(action, -1);
    }

    private void sendControl(String action, long seekPosition) {
        Intent intent = new Intent(ACTION_CONTROL)
            .setPackage(getPackageName())
            .putExtra(EXTRA_CONTROL, action);
        if (seekPosition >= 0) intent.putExtra(EXTRA_POSITION, seekPosition / 1000.0);
        if ("repeat".equals(action) || "shuffle".equals(action)) {
            intent.putExtra(EXTRA_REPEAT, repeatMode)
                .putExtra(EXTRA_SHUFFLE, shuffleEnabled);
        }
        sendBroadcast(intent);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Воспроизведение Sawt", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Управление нативным воспроизведением Sawt");
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (!modeSyncOnly) stopNative();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    public static Intent startIntent(Context context, String action) {
        return new Intent(context, MediaPlaybackService.class).setAction(action);
    }
}
