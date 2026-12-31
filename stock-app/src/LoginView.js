import React, { Component } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, KeyboardAvoidingView, StatusBar, AsyncStorage, Modal,
} from 'react-native';
import { C, DEFAULT_BASE_URL, SERVER_KEY } from './theme';
import { getBaseUrl, setBaseUrl } from './api';
import BrandMark from './BrandMark';

export default class LoginView extends Component {
  constructor(props) {
    super(props);
    this.state = {
      username: '',
      password: '',
      showPwd: false,
      focus: '',
      loading: false,
      error: '',
      serverOpen: false,
      serverInput: getBaseUrl(),
    };
  }

  componentDidMount() {
    this.setState({ serverInput: getBaseUrl() });
  }

  saveServer = async (url) => {
    const finalUrl = String(url || '').trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;
    setBaseUrl(finalUrl);
    try {
      await AsyncStorage.setItem(SERVER_KEY, finalUrl);
    } catch (e) { /* ignore */ }
    this.setState({ serverOpen: false, serverInput: finalUrl, error: '' });
  };

  doLogin = async () => {
    const { username, password } = this.state;
    if (!username.trim()) {
      this.setState({ error: '请输入账号' });
      return;
    }
    if (!password) {
      this.setState({ error: '请输入密码' });
      return;
    }
    const cleanUser = String(username).replace(/[^\x21-\x7E]/g, '').trim();
    const cleanPwd = String(password).replace(/[\r\n]/g, '');
    this.setState({ loading: true, error: '' });
    try {
      const res = await fetch(getBaseUrl() + '/operate/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password: cleanPwd }),
      });
      const json = await res.json();
      if (json && json.code === 1 && json.data && json.data.token) {
        this.setState({ loading: false });
        this.props.onLogin(json.data);
      } else {
        this.setState({ loading: false, error: (json && json.msg) || '账号或密码错误' });
      }
    } catch (e) {
      this.setState({ loading: false, error: '无法连接行情服务，请检查网络' });
    }
  };

  render() {
    const { loading, error, showPwd } = this.state;
    return (
      <KeyboardAvoidingView style={s.root} behavior="padding" enabled>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <View style={s.topGlow} />
        <View style={s.content}>
          <View style={s.brand}>
            <BrandMark size={76} />
            <Text style={s.title}>股海行情</Text>
            <Text style={s.slogan}>STOCK MARKET INSIGHT</Text>
          </View>

          <View style={s.card}>
            <View style={s.cardHead}>
              <View style={s.accent} />
              <Text style={s.cardTitle}>账号登录</Text>
            </View>

            <View style={[s.field, this.state.focus === 'user' ? s.fieldOn : null]}>
              <Text style={s.fieldIcon}>ID</Text>
              <TextInput
                style={s.input}
                placeholder="请输入账号"
                placeholderTextColor={C.dim}
                value={this.state.username}
                onChangeText={username => this.setState({ username: String(username).replace(/[^\x21-\x7E]/g, ''), error: '' })}
                underlineColorAndroid="transparent"
                onFocus={() => this.setState({ focus: 'user' })}
                onBlur={() => this.setState({ focus: '' })}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                onSubmitEditing={() => this.pwdInput && this.pwdInput.focus()}
              />
            </View>

            <View style={[s.field, this.state.focus === 'pwd' ? s.fieldOn : null]}>
              <Text style={s.fieldIcon}>••</Text>
              <TextInput
                ref={ref => { this.pwdInput = ref; }}
                style={s.input}
                placeholder="请输入密码"
                placeholderTextColor={C.dim}
                value={this.state.password}
                onChangeText={password => this.setState({ password, error: '' })}
                underlineColorAndroid="transparent"
                onFocus={() => this.setState({ focus: 'pwd' })}
                onBlur={() => this.setState({ focus: '' })}
                secureTextEntry={!showPwd}
                autoCapitalize="none"
                returnKeyType="go"
                onSubmitEditing={this.doLogin}
              />
              <TouchableOpacity
                onPress={() => this.setState({ showPwd: !showPwd })}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text style={s.eye}>{showPwd ? '隐藏' : '显示'}</Text>
              </TouchableOpacity>
            </View>

            {error ? (
              <View style={s.errBox}>
                <Text style={s.errText}>{error}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={s.btn}
              onPress={this.doLogin}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator size="small" color={C.bgDeep} />
              ) : (
                <Text style={s.btnText}>登 录</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={s.bottom}>
            <TouchableOpacity onPress={() => this.setState({ serverOpen: true, serverInput: getBaseUrl() })}>
              <Text style={s.server}>{getBaseUrl().replace(/^https?:\/\//, '')}  ·  切换服务</Text>
            </TouchableOpacity>
            <Text style={s.version}>股海行情 v1.1.0</Text>
          </View>
        </View>

        <Modal
          visible={this.state.serverOpen}
          transparent
          animationType="fade"
          onRequestClose={() => this.setState({ serverOpen: false })}
        >
          <View style={s.modalMask}>
            <View style={s.modal}>
              <Text style={s.modalTitle}>服务器地址</Text>
              <Text style={s.modalHint}>默认使用线上服务，本地开发可切换为电脑 IP:7101</Text>
              <View style={[s.field, this.state.focus === 'server' ? s.fieldOn : null]}>
                <Text style={s.fieldIcon}>URL</Text>
                <TextInput
                  style={s.input}
                  value={this.state.serverInput}
                  onChangeText={serverInput => this.setState({ serverInput })}
                  underlineColorAndroid="transparent"
                  onFocus={() => this.setState({ focus: 'server' })}
                  onBlur={() => this.setState({ focus: '' })}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              <View style={s.modalBtns}>
                <TouchableOpacity style={s.modalBtnGhost} onPress={() => this.saveServer(DEFAULT_BASE_URL)}>
                  <Text style={s.modalBtnGhostText}>恢复线上</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.modalBtn} onPress={() => this.saveServer(this.state.serverInput)}>
                  <Text style={s.modalBtnText}>保存</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    );
  }
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
  },
  topGlow: {
    position: 'absolute',
    top: -160,
    right: -120,
    width: 380,
    height: 380,
    borderRadius: 190,
    backgroundColor: 'rgba(246,185,76,0.06)',
  },
  content: {
    flex: 1,
    paddingHorizontal: 28,
    justifyContent: 'center',
  },
  brand: {
    alignItems: 'center',
    marginBottom: 42,
  },
  title: {
    color: C.text,
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: 5,
    marginTop: 20,
  },
  slogan: {
    color: C.gold,
    fontSize: 11,
    letterSpacing: 2.5,
    marginTop: 8,
  },
  card: {
    backgroundColor: C.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
    padding: 22,
    paddingTop: 20,
    elevation: 6,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 22,
  },
  accent: {
    width: 3,
    height: 16,
    backgroundColor: C.gold,
    borderRadius: 2,
    marginRight: 9,
  },
  cardTitle: {
    color: C.text,
    fontSize: 16,
    fontWeight: '600',
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bgDeep,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.line,
    height: 48,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  fieldOn: {
    borderColor: C.gold,
  },
  fieldIcon: {
    color: C.gold,
    fontSize: 12,
    fontWeight: '700',
    width: 28,
  },
  input: {
    flex: 1,
    color: C.text,
    fontSize: 15,
    paddingVertical: 0,
  },
  eye: {
    color: C.sub,
    fontSize: 12,
    paddingLeft: 8,
  },
  errBox: {
    backgroundColor: 'rgba(240,82,82,0.12)',
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  errText: {
    color: C.red,
    fontSize: 12,
  },
  btn: {
    backgroundColor: C.gold,
    borderRadius: 10,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    elevation: 4,
  },
  btnText: {
    color: C.bgDeep,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 4,
  },
  bottom: {
    alignItems: 'center',
    marginTop: 36,
  },
  server: {
    color: C.dim,
    fontSize: 11,
  },
  version: {
    color: C.dim,
    fontSize: 11,
    marginTop: 6,
  },
  modalMask: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modal: {
    width: '100%', backgroundColor: C.card, borderRadius: 14,
    borderWidth: 1, borderColor: C.line, padding: 20,
  },
  modalTitle: { color: C.text, fontSize: 16, fontWeight: '700' },
  modalHint: { color: C.dim, fontSize: 11, marginTop: 6, marginBottom: 14 },
  modalBtns: { flexDirection: 'row', marginTop: 6 },
  modalBtnGhost: {
    flex: 1, height: 42, borderRadius: 9, borderWidth: 1, borderColor: C.line,
    alignItems: 'center', justifyContent: 'center', marginRight: 8,
  },
  modalBtnGhostText: { color: C.sub, fontSize: 13 },
  modalBtn: {
    flex: 1, height: 42, borderRadius: 9, backgroundColor: C.gold,
    alignItems: 'center', justifyContent: 'center',
  },
  modalBtnText: { color: C.bgDeep, fontSize: 13, fontWeight: '700' },
});
