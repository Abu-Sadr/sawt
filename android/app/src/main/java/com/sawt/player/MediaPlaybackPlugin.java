package com.sawt.player;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;

import androidx.core.content.ContextCompat;
import androidx.annotation.Nullable;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

@CapacitorPlugin(
    name = "MediaPlayback",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class MediaPlaybackPlugin extends Plugin {
    private BroadcastReceiver statusReceiver;
    private final Map<String, File> transferFiles = new HashMap<>();
    private final Map<String, FileOutputStream> transferStreams = new HashMap<>();

    @Override
    public void load() {
        super.load();
        statusReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (MediaPlaybackService.ACTION_CONTROL.equals(intent.getAction())) {
                    JSObject event = new JSObject();
                    event.put("action", intent.getStringExtra(MediaPlaybackService.EXTRA_CONTROL));
                    if (intent.hasExtra(MediaPlaybackService.EXTRA_POSITION)) {
                        event.put("position", intent.getDoubleExtra(MediaPlaybackService.EXTRA_POSITION, 0));
                    }
                    if (intent.hasExtra(MediaPlaybackService.EXTRA_REPEAT)) {
                        event.put("repeat", intent.getStringExtra(MediaPlaybackService.EXTRA_REPEAT));
                    }
                    if (intent.hasExtra(MediaPlaybackService.EXTRA_SHUFFLE)) {
                        event.put("shuffle", intent.getBooleanExtra(MediaPlaybackService.EXTRA_SHUFFLE, false));
                    }
                    if (intent.hasExtra("trackId")) event.put("trackId", intent.getStringExtra("trackId"));
                    notifyListeners("mediaControl", event, true);
                } else if (MediaPlaybackService.ACTION_STATUS.equals(intent.getAction())) {
                    JSObject event = new JSObject();
                    event.put("title", intent.getStringExtra("title"));
                    event.put("state", intent.getStringExtra("state"));
                    event.put("isPlaying", intent.getBooleanExtra("isPlaying", false));
                    event.put("position", intent.getLongExtra("position", 0) / 1000.0);
                    event.put("duration", intent.getLongExtra("duration", 0) / 1000.0);
                    event.put("error", intent.getStringExtra("error"));
                    notifyListeners("playbackStatus", event, false);
                }
            }
        };
        IntentFilter filter = new IntentFilter(MediaPlaybackService.ACTION_CONTROL);
        filter.addAction(MediaPlaybackService.ACTION_STATUS);
        ContextCompat.registerReceiver(getContext(), statusReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        java.util.List<String[]> list = new java.util.ArrayList<>();
        try {
            org.json.JSONArray items = call.getArray("items");
            for (int i = 0; items != null && i < items.length(); i++) {
                org.json.JSONObject o = items.getJSONObject(i);
                list.add(new String[] { o.getString("id"), o.getString("uri"), o.getString("title") });
            }
        } catch (org.json.JSONException e) {
            call.reject("Некорректная очередь");
            return;
        }
        MediaPlaybackService.queue = list;
        call.resolve();
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        Intent intent = MediaPlaybackService.startIntent(getContext(), MediaPlaybackService.ACTION_PREPARE);
        intent.putExtra(MediaPlaybackService.EXTRA_TITLE, call.getString("title", "Sawt"));
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION, secondsToMillis(call.getDouble("position", 0.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_PLAYING, call.getBoolean("playing", false));
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void load(PluginCall call) {
        loadSource(call, call.getBoolean("autoPlay", true));
    }

    @PluginMethod
    public void unload(PluginCall call) {
        Intent intent = MediaPlaybackService.startIntent(getContext(), MediaPlaybackService.ACTION_UNLOAD);
        intent.putExtra(MediaPlaybackService.EXTRA_TITLE, call.getString("title", "Sawt"));
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION, secondsToMillis(call.getDouble("position", 0.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_PLAYING, call.getBoolean("playing", false));
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void playUri(PluginCall call) {
        loadSource(call, true);
    }

    private void loadSource(PluginCall call, boolean autoPlay) {
        String uri = call.getString("uri");
        if (uri == null || uri.trim().isEmpty()) {
            call.reject("Для MediaPlayer не передан URI источника.");
            return;
        }
        Intent intent = MediaPlaybackService.startIntent(getContext(), MediaPlaybackService.ACTION_LOAD);
        intent.putExtra(MediaPlaybackService.EXTRA_URI, uri);
        intent.putExtra(MediaPlaybackService.EXTRA_TITLE, call.getString("title", "Sawt"));
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION, secondsToMillis(call.getDouble("position", 0.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_AUTOPLAY, autoPlay);
        intent.putExtra(MediaPlaybackService.EXTRA_VOLUME, call.getFloat("volume", 1f));
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void getLocalFileUri(PluginCall call) {
        String transferId = safeTransferId(call.getString("transferId"));
        if (transferId == null) {
            call.reject("Некорректный идентификатор локального файла.");
            return;
        }
        String extension = fileExtension(call.getString("fileName", "audio.bin"));
        File file = new File(new File(getContext().getCacheDir(), "sawt-media"), transferId + "." + extension);
        File complete = new File(file.getPath() + ".complete");
        JSObject result = new JSObject();
        result.put("uri", file.isFile() && file.length() > 0 && complete.isFile()
            ? Uri.fromFile(file).toString() : "");
        call.resolve(result);
    }

    @PluginMethod
    public void beginLocalFile(PluginCall call) {
        String transferId = safeTransferId(call.getString("transferId"));
        if (transferId == null) {
            call.reject("Некорректный идентификатор локального файла.");
            return;
        }
        String extension = fileExtension(call.getString("fileName", "audio.bin"));
        File directory = new File(getContext().getCacheDir(), "sawt-media");
        if (!directory.exists() && !directory.mkdirs()) {
            call.reject("Не удалось создать кэш для нативного воспроизведения.");
            return;
        }
        File file = new File(directory, transferId + "." + extension);
        try {
            FileOutputStream previous = transferStreams.remove(transferId);
            if (previous != null) previous.close();
            File complete = new File(file.getPath() + ".complete");
            if (complete.exists() && !complete.delete()) {
                call.reject("Не удалось обновить нативный кэш.");
                return;
            }
            if (file.exists() && !file.delete()) {
                call.reject("Не удалось заменить файл в нативном кэше.");
                return;
            }
            transferStreams.put(transferId, new FileOutputStream(file, false));
            transferFiles.put(transferId, file);
            call.resolve();
        } catch (IOException exception) {
            call.reject("Не удалось подготовить локальный аудиофайл.", exception);
        }
    }

    @PluginMethod
    public void writeLocalFileChunk(PluginCall call) {
        String transferId = safeTransferId(call.getString("transferId"));
        FileOutputStream stream = transferId == null ? null : transferStreams.get(transferId);
        String data = call.getString("data");
        if (stream == null || data == null) {
            call.reject("Локальный файловый поток не открыт.");
            return;
        }
        try {
            stream.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (IllegalArgumentException | IOException exception) {
            call.reject("Не удалось записать часть локального файла.", exception);
        }
    }

    @PluginMethod
    public void finishLocalFile(PluginCall call) {
        String transferId = safeTransferId(call.getString("transferId"));
        FileOutputStream stream = transferId == null ? null : transferStreams.remove(transferId);
        File file = transferId == null ? null : transferFiles.remove(transferId);
        if (stream == null || file == null) {
            call.reject("Локальный файловый поток не найден.");
            return;
        }
        try {
            stream.close();
            if (!new File(file.getPath() + ".complete").createNewFile()) {
                call.reject("Не удалось отметить готовую копию файла.");
                return;
            }
            JSObject result = new JSObject();
            result.put("uri", Uri.fromFile(file).toString());
            call.resolve(result);
        } catch (IOException exception) {
            call.reject("Не удалось завершить запись локального файла.", exception);
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        sendCommand(call, MediaPlaybackService.ACTION_PLAY);
    }

    @PluginMethod
    public void pause(PluginCall call) {
        sendCommand(call, MediaPlaybackService.ACTION_PAUSE);
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        Intent intent = MediaPlaybackService.startIntent(getContext(), MediaPlaybackService.ACTION_SEEK);
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION, secondsToMillis(call.getDouble("position", 0.0)));
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        Intent intent = MediaPlaybackService.startIntent(getContext(), MediaPlaybackService.ACTION_VOLUME);
        intent.putExtra(MediaPlaybackService.EXTRA_VOLUME, call.getFloat("volume", 1f));
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void setModes(PluginCall call) {
        String repeat = call.getString("repeat");
        if (!"off".equals(repeat) && !"all".equals(repeat) && !"one".equals(repeat)) {
            call.reject("Некорректный режим повтора.");
            return;
        }
        Intent intent = MediaPlaybackService.startIntent(getContext(), MediaPlaybackService.ACTION_MODES);
        intent.putExtra(MediaPlaybackService.EXTRA_REPEAT, repeat);
        intent.putExtra(MediaPlaybackService.EXTRA_SHUFFLE, call.getBoolean("shuffle", false));
        try {
            getContext().startService(intent);
            call.resolve();
        } catch (IllegalStateException exception) {
            call.reject("Не удалось синхронизировать режимы воспроизведения.", exception);
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        android.content.SharedPreferences prefs = getContext().getSharedPreferences(
            MediaPlaybackService.PREFS, Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        result.put("title", prefs.getString("title", "Sawt"));
        result.put("uri", prefs.getString("uri", ""));
        result.put("state", prefs.getString("state", "idle"));
        result.put("isPlaying", prefs.getBoolean("isPlaying", false));
        result.put("position", prefs.getLong("position", 0) / 1000.0);
        result.put("duration", prefs.getLong("duration", 0) / 1000.0);
        result.put("error", prefs.getString("error", ""));
        result.put("repeat", prefs.getString("repeat", "off"));
        result.put("shuffle", prefs.getBoolean("shuffle", false));
        call.resolve(result);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(MediaPlaybackService.startIntent(getContext(), MediaPlaybackService.ACTION_STOP));
        call.resolve();
    }

    private void sendCommand(PluginCall call, String action) {
        ContextCompat.startForegroundService(getContext(), MediaPlaybackService.startIntent(getContext(), action));
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            resolvePermission(call, true);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        resolvePermission(call, getPermissionState("notifications") == PermissionState.GRANTED);
    }

    private void resolvePermission(PluginCall call, boolean granted) {
        JSObject result = new JSObject();
        result.put("granted", granted);
        call.resolve(result);
    }

    private long secondsToMillis(double seconds) {
        return Math.max(0, Math.round(seconds * 1000));
    }

    @Nullable
    private String safeTransferId(@Nullable String value) {
        if (value == null || !value.matches("[A-Za-z0-9_-]{1,80}")) return null;
        return value;
    }

    private String fileExtension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        if (dot < 0 || dot == fileName.length() - 1) return "bin";
        String extension = fileName.substring(dot + 1).toLowerCase();
        return extension.matches("[a-z0-9]{1,8}") ? extension : "bin";
    }

    @Override
    protected void handleOnDestroy() {
        if (statusReceiver != null) {
            getContext().unregisterReceiver(statusReceiver);
            statusReceiver = null;
        }
        for (FileOutputStream stream : transferStreams.values()) {
            try {
                stream.close();
            } catch (IOException ignored) {
            }
        }
        transferStreams.clear();
        transferFiles.clear();
        super.handleOnDestroy();
    }
}
