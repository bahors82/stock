import React, { Component } from 'react';
import { View, AsyncStorage } from 'react-native';
import SplashView from './SplashView';
import LoginView from './LoginView';
import MainView from './MainView';
import { C, SERVER_KEY } from './theme';
import { setBaseUrl } from './api';

export default class App extends Component {
  constructor(props) {
    super(props);
    this.state = { stage: 'boot', auth: null };
  }

  componentDidMount() {
    this.bootstrap();
  }

  bootstrap = async () => {
    let auth = null;
    try {
      const url = await AsyncStorage.getItem(SERVER_KEY);
      if (url) setBaseUrl(url);
      const raw = await AsyncStorage.getItem('auth');
      if (raw) auth = JSON.parse(raw);
    } catch (e) {
      auth = null;
    }
    // 短暂展示启动页，随后进入主界面或登录页
    setTimeout(() => {
      this.setState({
        stage: auth && auth.token ? 'main' : 'login',
        auth: auth && auth.token ? auth : null,
      });
    }, 650);
  };

  onLogin = async (auth) => {
    try {
      await AsyncStorage.setItem('auth', JSON.stringify(auth));
    } catch (e) {
      // 忽略存储异常，仍可继续使用
    }
    this.setState({ auth, stage: 'main' });
  };

  render() {
    const { stage, auth } = this.state;
    if (stage === 'boot') return <SplashView />;
    if (stage === 'main') return <MainView auth={auth} />;
    if (stage === 'login') return <LoginView onLogin={this.onLogin} />;
    return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  }
}
