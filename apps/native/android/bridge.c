#include <jni.h>
#include <string.h>
#include "co_growth.h"

JNIEXPORT jstring JNICALL Java_cn_cogrowth_local_MainActivity_startLocal(
    JNIEnv *env, jclass cls, jstring directory) {
    (void)cls;
    if (!directory) return NULL;
    const char *path = (*env)->GetStringUTFChars(env, directory, NULL);
    if (!path) return NULL;
    char entry[CG_LOCAL_URL_BYTES] = {0};
    int ok = cg_local_entry(path, entry, sizeof(entry));
    (*env)->ReleaseStringUTFChars(env, directory, path);
    return ok ? (*env)->NewStringUTF(env, entry) : NULL;
}

JNIEXPORT jboolean JNICALL Java_cn_cogrowth_local_MainActivity_allowExternal(
    JNIEnv *env, jclass cls, jstring value) {
    (void)cls;
    if (!value) return JNI_FALSE;
    const char *url = (*env)->GetStringUTFChars(env, value, NULL);
    if (!url) return JNI_FALSE;
    int permitted = cg_local_external(url);
    (*env)->ReleaseStringUTFChars(env, value, url);
    return permitted ? JNI_TRUE : JNI_FALSE;
}
